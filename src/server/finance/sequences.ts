import { and, eq, isNull, sql } from "drizzle-orm";

import { getIndianFinancialYearLabel } from "@/lib/time";
import { documentSequences, type DocumentType } from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";

const DEFAULT_PREFIXES: Record<DocumentType, string> = {
  QUOTATION: "QTN",
  SALES_ORDER: "SO",
  SALES_INVOICE: "INV",
  CREDIT_NOTE: "CN",
  PURCHASE_ORDER: "PO",
  PURCHASE_BILL: "BILL",
  DEBIT_NOTE: "DN",
  PAYMENT_RECEIPT: "REC",
  PAYMENT_MADE: "PAY",
  JOURNAL_ENTRY: "JE",
  OPENING_BALANCE: "OB",
};

function shortFySegment(financialYear: string): string {
  // "FY2026-27" -> "26-27"
  const match = /^FY(\d{2})(\d{2})-(\d{2})$/.exec(financialYear);
  return match ? `${match[2]}-${match[3]}` : financialYear;
}

export interface AllocateSequenceParams {
  organizationId: string;
  companyId: string;
  branchId?: string | null;
  documentType: DocumentType;
  documentDate: Date | string;
  financialYearStartMonth?: number;
  customPrefix?: string;
}

export interface AllocatedSequenceResult {
  documentNumber: string;
  sequenceNumber: number;
  financialYear: string;
  prefix: string;
}

/**
 * Atomically allocate a gap-free, FY-scoped document number inside `withTenantTx`.
 * Uses `INSERT ... ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE` row lock
 * so concurrent callers never collide or skip numbers (rolls back cleanly if tx fails).
 */
export async function allocateDocumentNumber(
  tx: TenantTransaction,
  params: AllocateSequenceParams,
): Promise<AllocatedSequenceResult> {
  const financialYear = getIndianFinancialYearLabel(params.documentDate);
  const branchId = params.branchId ?? null;
  const prefix = (params.customPrefix ?? DEFAULT_PREFIXES[params.documentType]).toUpperCase();

  await tx
    .insert(documentSequences)
    .values({
      organizationId: params.organizationId,
      companyId: params.companyId,
      branchId,
      documentType: params.documentType,
      financialYear,
      prefix,
      nextNumber: 1,
      padding: 4,
    })
    .onConflictDoNothing();

  const branchCondition =
    branchId === null
      ? isNull(documentSequences.branchId)
      : eq(documentSequences.branchId, branchId);

  const [seq] = await tx
    .select()
    .from(documentSequences)
    .where(
      and(
        eq(documentSequences.organizationId, params.organizationId),
        eq(documentSequences.companyId, params.companyId),
        branchCondition,
        eq(documentSequences.documentType, params.documentType),
        eq(documentSequences.financialYear, financialYear),
      ),
    )
    .for("update")
    .limit(1);

  if (!seq) {
    throw new Error("Failed to lock document sequence row");
  }

  const assignedNumber = seq.nextNumber;

  await tx
    .update(documentSequences)
    .set({
      nextNumber: assignedNumber + 1,
      updatedAt: sql`NOW()`,
    })
    .where(
      and(
        eq(documentSequences.organizationId, params.organizationId),
        eq(documentSequences.id, seq.id),
      ),
    );

  const padded = String(assignedNumber).padStart(seq.padding, "0");
  const documentNumber = `${seq.prefix}/${shortFySegment(financialYear)}/${padded}`;

  return {
    documentNumber,
    sequenceNumber: assignedNumber,
    financialYear,
    prefix: seq.prefix,
  };
}
