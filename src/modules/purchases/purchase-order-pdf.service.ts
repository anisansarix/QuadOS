import { and, asc, eq } from "drizzle-orm";

import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  parties,
  purchaseOrderLines,
  purchaseOrders,
  warehouses,
} from "@/server/db/schema";
import { NotFoundError } from "@/server/http/errors";
import { buildPurchaseOrderDocDefinition } from "@/server/pdf/commercial-documents.template";
import { defaultPdfRenderer, type PdfRenderer } from "@/server/pdf/renderer";

function sanitizePdfFilename(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${cleaned || "purchase-order"}.pdf`;
}

export async function generatePurchaseOrderPdf(
  ctx: TenantContext,
  purchaseOrderId: string,
  renderer: PdfRenderer = defaultPdfRenderer,
): Promise<{ buffer: Buffer; filename: string }> {
  authorize(ctx, "purchase:read");

  const payload = await withTenantTx(ctx.organizationId, async (tx) => {
    const [order] = await tx
      .select()
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, ctx.organizationId),
          eq(purchaseOrders.id, purchaseOrderId),
        ),
      )
      .limit(1);
    if (!order) throw new NotFoundError("Purchase order not found");

    const [company] = await tx
      .select({
        name: companies.name,
        legalName: companies.legalName,
        pan: companies.pan,
        pdfSettings: companies.pdfSettings,
      })
      .from(companies)
      .where(
        and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, order.companyId)),
      )
      .limit(1);
    if (!company) throw new NotFoundError("Company not found");

    const [branch] = await tx
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, order.branchId)))
      .limit(1);
    if (!branch) throw new NotFoundError("Branch not found");

    const [vendor] = await tx
      .select()
      .from(parties)
      .where(and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, order.vendorId)))
      .limit(1);
    if (!vendor) throw new NotFoundError("Vendor not found");

    let deliveryWarehouseName: string | null = null;
    if (order.warehouseId) {
      const [wh] = await tx
        .select({ name: warehouses.name })
        .from(warehouses)
        .where(
          and(
            eq(warehouses.organizationId, ctx.organizationId),
            eq(warehouses.id, order.warehouseId),
          ),
        )
        .limit(1);
      deliveryWarehouseName = wh?.name ?? null;
    }

    const lines = await tx
      .select()
      .from(purchaseOrderLines)
      .where(
        and(
          eq(purchaseOrderLines.organizationId, ctx.organizationId),
          eq(purchaseOrderLines.purchaseOrderId, purchaseOrderId),
        ),
      )
      .orderBy(asc(purchaseOrderLines.lineNumber));

    return { order, company, branch, vendor, deliveryWarehouseName, lines };
  });

  const branchAddress = [
    payload.branch.addressLine1,
    payload.branch.addressLine2,
    payload.branch.city,
    payload.branch.pincode,
  ]
    .filter(Boolean)
    .join(", ");

  const docDefinition = buildPurchaseOrderDocDefinition(
    {
      company: {
        name: payload.company.name,
        legalName: payload.company.legalName,
        pan: payload.company.pan,
        branchName: payload.branch.name,
        branchGstin: payload.branch.gstin,
        branchStateCode: payload.branch.stateCode,
        branchAddress,
      },
      vendor: {
        name: payload.vendor.name,
        gstin: payload.vendor.gstin,
        stateCode: payload.vendor.stateCode,
      },
      deliveryWarehouseName: payload.deliveryWarehouseName,
      order: payload.order,
      lines: payload.lines,
    },
    payload.company.pdfSettings,
  );

  const buffer = await renderer.renderPdf(docDefinition);
  return { buffer, filename: sanitizePdfFilename(payload.order.orderNumber) };
}
