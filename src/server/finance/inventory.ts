import Decimal from "decimal.js";
import { and, eq, sql } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import { stockBalances, stockLedgerEntries } from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { ConflictError, ValidationError } from "@/server/http/errors";

export type StockSourceDocType =
  | "SALES_INVOICE"
  | "CREDIT_NOTE"
  | "PURCHASE_BILL"
  | "DEBIT_NOTE"
  | "OPENING_STOCK"
  | "ADJUSTMENT"
  | "REVERSAL";

export interface StockMovementInput {
  organizationId: string;
  companyId: string;
  warehouseId: string;
  itemId: string;
  movementDate: string;
  sourceDocType: StockSourceDocType;
  sourceDocId: string;
  sourceLineId?: string | null;
  qtyDelta: Decimal.Value;
  /** Used for inbound movements (`qtyDelta > 0`), or fallback when stock-out occurs at `prevQty <= 0`. */
  unitCost?: Decimal.Value;
  allowNegativeStock?: boolean;
  createdByUserId?: string | null;
}

export interface StockMovementResult {
  entryId: string;
  unitCost: string;
  valueDelta: string;
  runningQty: string;
  runningAvgCost: string;
  runningValuation: string;
}

const ZERO = new Decimal(0);

function round4(val: Decimal): Decimal {
  return val.toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
}

/**
 * Atomically update locked `stock_balances` using moving weighted-average valuation
 * and append an immutable `stock_ledger_entries` row inside `withTenantTx`.
 */
export async function recordStockMovement(
  tx: TenantTransaction,
  input: StockMovementInput,
): Promise<StockMovementResult> {
  const qtyDelta = round4(toDecimal(input.qtyDelta));
  if (qtyDelta.isZero()) {
    throw new ValidationError("Stock movement qtyDelta cannot be zero");
  }

  await tx
    .insert(stockBalances)
    .values({
      organizationId: input.organizationId,
      companyId: input.companyId,
      warehouseId: input.warehouseId,
      itemId: input.itemId,
      qtyOnHand: "0.0000",
      avgUnitCost: "0.0000",
      valuationAmount: "0.0000",
    })
    .onConflictDoNothing();

  const [balance] = await tx
    .select()
    .from(stockBalances)
    .where(
      and(
        eq(stockBalances.organizationId, input.organizationId),
        eq(stockBalances.companyId, input.companyId),
        eq(stockBalances.warehouseId, input.warehouseId),
        eq(stockBalances.itemId, input.itemId),
      ),
    )
    .for("update")
    .limit(1);

  if (!balance) {
    throw new Error("Failed to lock stock_balances row");
  }

  const prevQty = toDecimal(balance.qtyOnHand);
  const prevAvg = toDecimal(balance.avgUnitCost);
  const prevVal = toDecimal(balance.valuationAmount);
  const nextQty = round4(prevQty.plus(qtyDelta));

  let appliedUnitCost: Decimal;
  let valueDelta: Decimal;
  let nextAvg: Decimal;
  let nextVal: Decimal;

  if (qtyDelta.gt(0)) {
    appliedUnitCost = round4(toDecimal(input.unitCost ?? prevAvg));
    if (appliedUnitCost.isNegative()) {
      throw new ValidationError("Inbound stock unitCost cannot be negative");
    }
    valueDelta = round4(qtyDelta.times(appliedUnitCost));

    if (prevQty.lte(0)) {
      nextVal = round4(nextQty.times(appliedUnitCost));
      nextAvg = nextQty.gt(0) ? appliedUnitCost : ZERO;
    } else {
      nextVal = round4(prevVal.plus(valueDelta));
      nextAvg = nextQty.gt(0) ? round4(nextVal.dividedBy(nextQty)) : ZERO;
    }
  } else {
    if (input.allowNegativeStock !== true && nextQty.isNegative()) {
      throw new ConflictError("INSUFFICIENT_STOCK", {
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        availableQty: prevQty.toFixed(MONEY_SCALE),
        requestedQty: qtyDelta.abs().toFixed(MONEY_SCALE),
      });
    }

    appliedUnitCost = prevQty.gt(0) ? prevAvg : round4(toDecimal(input.unitCost ?? prevAvg));
    if (appliedUnitCost.isNegative()) {
      appliedUnitCost = ZERO;
    }
    valueDelta = round4(qtyDelta.times(appliedUnitCost));
    nextVal = nextQty.isZero() ? ZERO : round4(prevVal.plus(valueDelta));
    nextAvg = nextQty.isZero() ? ZERO : prevQty.gt(0) ? prevAvg : appliedUnitCost;
  }

  await tx
    .update(stockBalances)
    .set({
      qtyOnHand: nextQty.toFixed(MONEY_SCALE),
      avgUnitCost: nextAvg.toFixed(MONEY_SCALE),
      valuationAmount: nextVal.toFixed(MONEY_SCALE),
      updatedAt: sql`NOW()`,
    })
    .where(
      and(eq(stockBalances.organizationId, input.organizationId), eq(stockBalances.id, balance.id)),
    );

  const [entry] = await tx
    .insert(stockLedgerEntries)
    .values({
      organizationId: input.organizationId,
      companyId: input.companyId,
      warehouseId: input.warehouseId,
      itemId: input.itemId,
      movementDate: input.movementDate,
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      sourceLineId: input.sourceLineId ?? null,
      qtyDelta: qtyDelta.toFixed(MONEY_SCALE),
      unitCost: appliedUnitCost.toFixed(MONEY_SCALE),
      valueDelta: valueDelta.toFixed(MONEY_SCALE),
      runningQty: nextQty.toFixed(MONEY_SCALE),
      runningAvgCost: nextAvg.toFixed(MONEY_SCALE),
      runningValuation: nextVal.toFixed(MONEY_SCALE),
      createdByUserId: input.createdByUserId ?? null,
    })
    .returning({ id: stockLedgerEntries.id });

  return {
    entryId: entry!.id,
    unitCost: appliedUnitCost.toFixed(MONEY_SCALE),
    valueDelta: valueDelta.toFixed(MONEY_SCALE),
    runningQty: nextQty.toFixed(MONEY_SCALE),
    runningAvgCost: nextAvg.toFixed(MONEY_SCALE),
    runningValuation: nextVal.toFixed(MONEY_SCALE),
  };
}
