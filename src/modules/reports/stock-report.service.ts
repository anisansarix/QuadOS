import Decimal from "decimal.js";
import { and, asc, eq, gte, lte } from "drizzle-orm";

import { MONEY_SCALE } from "@/lib/money";
import type { StockLedgerQuery, StockSummaryQuery } from "@/modules/reports/schemas";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { items, stockBalances, stockLedgerEntries, warehouses } from "@/server/db/schema";

export async function getStockSummary(ctx: TenantContext, query: StockSummaryQuery) {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [
      eq(stockBalances.organizationId, ctx.organizationId),
      eq(stockBalances.companyId, query.companyId),
    ];
    if (query.warehouseId) {
      conditions.push(eq(stockBalances.warehouseId, query.warehouseId));
    }

    const rows = await tx
      .select({
        id: stockBalances.id,
        itemId: items.id,
        sku: items.sku,
        itemName: items.name,
        hsnSacCode: items.hsnSacCode,
        unitOfMeasure: items.unitOfMeasure,
        warehouseId: warehouses.id,
        warehouseCode: warehouses.code,
        warehouseName: warehouses.name,
        qtyOnHand: stockBalances.qtyOnHand,
        avgUnitCost: stockBalances.avgUnitCost,
        valuationAmount: stockBalances.valuationAmount,
      })
      .from(stockBalances)
      .innerJoin(
        items,
        and(
          eq(items.organizationId, stockBalances.organizationId),
          eq(items.id, stockBalances.itemId),
        ),
      )
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, stockBalances.organizationId),
          eq(warehouses.id, stockBalances.warehouseId),
        ),
      )
      .where(and(...conditions))
      .orderBy(asc(items.sku), asc(warehouses.code));

    const search = query.search?.trim().toLowerCase();
    const filtered = search
      ? rows.filter(
          (r) =>
            r.sku.toLowerCase().includes(search) ||
            r.itemName.toLowerCase().includes(search) ||
            r.hsnSacCode.toLowerCase().includes(search),
        )
      : rows;

    let totalQty = new Decimal(0);
    let totalValuation = new Decimal(0);
    for (const r of filtered) {
      totalQty = totalQty.plus(r.qtyOnHand);
      totalValuation = totalValuation.plus(r.valuationAmount);
    }

    return {
      companyId: query.companyId,
      rows: filtered,
      totalQty: totalQty.toFixed(MONEY_SCALE),
      totalValuation: totalValuation.toFixed(MONEY_SCALE),
    };
  });
}

export async function getStockLedger(ctx: TenantContext, query: StockLedgerQuery) {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [
      eq(stockLedgerEntries.organizationId, ctx.organizationId),
      eq(stockLedgerEntries.companyId, query.companyId),
    ];
    if (query.itemId) conditions.push(eq(stockLedgerEntries.itemId, query.itemId));
    if (query.warehouseId) conditions.push(eq(stockLedgerEntries.warehouseId, query.warehouseId));
    if (query.fromDate) conditions.push(gte(stockLedgerEntries.movementDate, query.fromDate));
    if (query.toDate) conditions.push(lte(stockLedgerEntries.movementDate, query.toDate));

    const rows = await tx
      .select({
        id: stockLedgerEntries.id,
        movementDate: stockLedgerEntries.movementDate,
        sourceDocType: stockLedgerEntries.sourceDocType,
        sourceDocId: stockLedgerEntries.sourceDocId,
        sku: items.sku,
        itemName: items.name,
        unitOfMeasure: items.unitOfMeasure,
        warehouseCode: warehouses.code,
        warehouseName: warehouses.name,
        qtyDelta: stockLedgerEntries.qtyDelta,
        unitCost: stockLedgerEntries.unitCost,
        valueDelta: stockLedgerEntries.valueDelta,
        runningQty: stockLedgerEntries.runningQty,
        runningAvgCost: stockLedgerEntries.runningAvgCost,
        runningValuation: stockLedgerEntries.runningValuation,
        createdAt: stockLedgerEntries.createdAt,
      })
      .from(stockLedgerEntries)
      .innerJoin(
        items,
        and(
          eq(items.organizationId, stockLedgerEntries.organizationId),
          eq(items.id, stockLedgerEntries.itemId),
        ),
      )
      .innerJoin(
        warehouses,
        and(
          eq(warehouses.organizationId, stockLedgerEntries.organizationId),
          eq(warehouses.id, stockLedgerEntries.warehouseId),
        ),
      )
      .where(and(...conditions))
      .orderBy(asc(stockLedgerEntries.movementDate), asc(stockLedgerEntries.createdAt))
      .limit(query.limit);

    return {
      companyId: query.companyId,
      rows,
    };
  });
}
