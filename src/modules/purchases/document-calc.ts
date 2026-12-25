import { and, eq, inArray } from "drizzle-orm";

import {
  calculateDocumentTaxes,
  type CalculatedDocumentTotals,
  type RoundingMode,
  type TaxType,
} from "@/lib/gst";
import type { PurchaseLineInput } from "@/modules/purchases/schemas";
import { branches, companies, items, parties, taxRates, warehouses } from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { NotFoundError, ValidationError } from "@/server/http/errors";

export interface ResolvedPurchaseLine {
  lineNumber: number;
  itemId: string | null;
  itemType: "GOODS" | "SERVICE";
  trackInventorySnapshot: boolean;
  warehouseId: string | null;
  description: string;
  hsnSacCode: string;
  unitOfMeasure: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  taxRateId: string | null;
  taxType: TaxType;
  cgstPercent: string;
  sgstPercent: string;
  igstPercent: string;
  cessPercent: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  cessAmount: string;
  lineTotal: string;
  itcEligibility: "ELIGIBLE" | "INELIGIBLE";
}

export async function resolveVendorBranchCompany(
  tx: TenantTransaction,
  params: {
    organizationId: string;
    companyId: string;
    branchId: string;
    vendorId: string;
  },
) {
  const [company] = await tx
    .select()
    .from(companies)
    .where(
      and(eq(companies.organizationId, params.organizationId), eq(companies.id, params.companyId)),
    )
    .limit(1);
  if (!company) throw new NotFoundError("Company not found");

  const [branch] = await tx
    .select()
    .from(branches)
    .where(
      and(
        eq(branches.organizationId, params.organizationId),
        eq(branches.companyId, params.companyId),
        eq(branches.id, params.branchId),
      ),
    )
    .limit(1);
  if (!branch) throw new NotFoundError("Branch not found in company");

  const [vendor] = await tx
    .select()
    .from(parties)
    .where(
      and(
        eq(parties.organizationId, params.organizationId),
        eq(parties.companyId, params.companyId),
        eq(parties.id, params.vendorId),
      ),
    )
    .limit(1);
  if (!vendor) throw new NotFoundError("Vendor not found in company");
  if (vendor.partyType !== "VENDOR" && vendor.partyType !== "BOTH") {
    throw new ValidationError("Selected party must be a VENDOR or BOTH");
  }

  return { company, branch, vendor };
}

export async function assertWarehousesInCompany(
  tx: TenantTransaction,
  params: {
    organizationId: string;
    companyId: string;
    warehouseIds: ReadonlyArray<string | null | undefined>;
  },
): Promise<void> {
  const uniqueIds = Array.from(
    new Set(params.warehouseIds.filter((id): id is string => Boolean(id))),
  );
  if (uniqueIds.length === 0) return;

  const rows = await tx
    .select({ id: warehouses.id })
    .from(warehouses)
    .where(
      and(
        eq(warehouses.organizationId, params.organizationId),
        eq(warehouses.companyId, params.companyId),
        inArray(warehouses.id, uniqueIds),
      ),
    );
  const found = new Set(rows.map((r) => r.id));
  for (const id of uniqueIds) {
    if (!found.has(id)) {
      throw new NotFoundError(`Warehouse not found in company: ${id}`);
    }
  }
}

export async function resolveAndCalculatePurchaseLines(
  tx: TenantTransaction,
  params: {
    organizationId: string;
    companyId: string;
    vendorStateCode: string;
    placeOfSupplyStateCode: string;
    documentDate: string;
    roundingMode: RoundingMode;
    lines: PurchaseLineInput[];
  },
): Promise<{ resolvedLines: ResolvedPurchaseLine[]; totals: CalculatedDocumentTotals }> {
  const itemIds = Array.from(
    new Set(params.lines.map((l) => l.itemId).filter((id): id is string => Boolean(id))),
  );
  const taxIds = Array.from(
    new Set(params.lines.map((l) => l.taxRateId).filter((id): id is string => Boolean(id))),
  );

  const itemMap = new Map<string, typeof items.$inferSelect>();
  if (itemIds.length > 0) {
    const itemRows = await tx
      .select()
      .from(items)
      .where(
        and(
          eq(items.organizationId, params.organizationId),
          eq(items.companyId, params.companyId),
          inArray(items.id, itemIds),
        ),
      );
    for (const row of itemRows) itemMap.set(row.id, row);
    for (const id of itemIds) {
      if (!itemMap.has(id)) throw new NotFoundError(`Item not found in company: ${id}`);
    }
  }

  const allTaxIds = new Set(taxIds);
  for (const row of itemMap.values()) {
    if (row.defaultTaxRateId) allTaxIds.add(row.defaultTaxRateId);
  }

  const taxMap = new Map<string, typeof taxRates.$inferSelect>();
  if (allTaxIds.size > 0) {
    const taxRows = await tx
      .select()
      .from(taxRates)
      .where(
        and(
          eq(taxRates.organizationId, params.organizationId),
          eq(taxRates.companyId, params.companyId),
          inArray(taxRates.id, Array.from(allTaxIds)),
        ),
      );
    for (const row of taxRows) taxMap.set(row.id, row);
  }

  const preparedMeta = params.lines.map((line, index) => {
    const item = line.itemId ? itemMap.get(line.itemId) : undefined;
    const taxRateId = line.taxRateId ?? item?.defaultTaxRateId ?? null;
    const taxRate = taxRateId ? taxMap.get(taxRateId) : undefined;
    if (taxRateId && !taxRate) {
      throw new NotFoundError(`Tax rate not found in company: ${taxRateId}`);
    }
    if (taxRate) {
      if (!taxRate.isActive) {
        throw new ValidationError(
          `TAX_RATE_INACTIVE: Tax rate ${taxRate.code} is inactive and cannot be used`,
        );
      }
      if (params.documentDate < taxRate.effectiveFrom) {
        throw new ValidationError(
          `TAX_RATE_NOT_EFFECTIVE: Tax rate ${taxRate.code} is effective from ${taxRate.effectiveFrom} and cannot be used on ${params.documentDate}`,
        );
      }
      if (taxRate.effectiveTo !== null && params.documentDate > taxRate.effectiveTo) {
        throw new ValidationError(
          `TAX_RATE_EXPIRED: Tax rate ${taxRate.code} expired on ${taxRate.effectiveTo} and cannot be used on ${params.documentDate}`,
        );
      }
    }

    const itemType = (item?.itemType ?? line.itemType) as "GOODS" | "SERVICE";
    const description = line.description ?? item?.name;
    const hsnSacCode = line.hsnSacCode ?? item?.hsnSacCode;
    const unitOfMeasure = line.unitOfMeasure ?? item?.unitOfMeasure ?? "NOS";

    if (!description) throw new ValidationError(`Line ${index + 1}: description is required`);
    if (!hsnSacCode) throw new ValidationError(`Line ${index + 1}: hsnSacCode is required`);

    return {
      lineNumber: index + 1,
      itemId: item?.id ?? null,
      itemType,
      trackInventorySnapshot: item?.itemType === "GOODS" ? item.trackInventory : false,
      warehouseId: line.warehouseId ?? null,
      description,
      hsnSacCode,
      unitOfMeasure,
      taxRateId,
      taxType: (taxRate?.taxType ?? "EXEMPT") as TaxType,
      cgstPercent: taxRate?.cgstPercent ?? "0.000",
      sgstPercent: taxRate?.sgstPercent ?? "0.000",
      igstPercent: taxRate?.igstPercent ?? "0.000",
      cessPercent: taxRate?.cessPercent ?? "0.000",
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountAmount: line.discountAmount ?? "0.0000",
      itcEligibility: (line.itcEligibility ?? "ELIGIBLE") as "ELIGIBLE" | "INELIGIBLE",
    };
  });

  // For Input GST: supplier is the vendor, place of supply is our receiving branch state
  const totals = calculateDocumentTaxes({
    supplierStateCode: params.vendorStateCode,
    placeOfSupplyStateCode: params.placeOfSupplyStateCode,
    roundingMode: params.roundingMode,
    lines: preparedMeta.map((m) => ({
      quantity: m.quantity,
      unitPrice: m.unitPrice,
      discountAmount: m.discountAmount,
      taxType: m.taxType,
      cgstPercent: m.cgstPercent,
      sgstPercent: m.sgstPercent,
      igstPercent: m.igstPercent,
      cessPercent: m.cessPercent,
      hsnSacCode: m.hsnSacCode,
    })),
  });

  const resolvedLines: ResolvedPurchaseLine[] = preparedMeta.map((m, idx) => {
    const calc = totals.lines[idx]!;
    return {
      lineNumber: m.lineNumber,
      itemId: m.itemId,
      itemType: m.itemType,
      trackInventorySnapshot: m.trackInventorySnapshot,
      warehouseId: m.warehouseId,
      description: m.description,
      hsnSacCode: calc.hsnSacCode,
      unitOfMeasure: m.unitOfMeasure,
      quantity: m.quantity,
      unitPrice: m.unitPrice,
      discountAmount: calc.discountAmount,
      taxRateId: m.taxRateId,
      taxType: m.taxType,
      cgstPercent: m.cgstPercent,
      sgstPercent: m.sgstPercent,
      igstPercent: m.igstPercent,
      cessPercent: m.cessPercent,
      taxableAmount: calc.taxableAmount,
      cgstAmount: calc.cgstAmount,
      sgstAmount: calc.sgstAmount,
      igstAmount: calc.igstAmount,
      cessAmount: calc.cessAmount,
      lineTotal: calc.lineTotal,
      itcEligibility: m.itcEligibility,
    };
  });

  return { resolvedLines, totals };
}
