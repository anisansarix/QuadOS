import { and, eq, isNull, sql } from "drizzle-orm";

import { getIndianFinancialYearLabel } from "@/lib/time";
import { branches, companies, documentSequences, type DocumentType } from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { ConflictError, NotFoundError } from "@/server/http/errors";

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

const BRANCH_SCOPED_DOC_TYPES = new Set<DocumentType>(["SALES_INVOICE", "CREDIT_NOTE"]);

const STATUTORY_DOC_NUMBER_REGEX = /^[A-Z0-9][A-Z0-9/-]{0,15}$/;

function shortFySegment(financialYear: string): string {
  // "FY2026-27" -> "26-27"; "FY2026" -> "2026"
  const rangeMatch = /^FY(\d{2})(\d{2})-(\d{2})$/.exec(financialYear);
  if (rangeMatch) return `${rangeMatch[2]}-${rangeMatch[3]}`;
  const singleMatch = /^FY(\d{4})$/.exec(financialYear);
  if (singleMatch) return singleMatch[1]!;
  return financialYear;
}

function compactFySegment(financialYear: string): string {
  // "FY2026-27" -> "2627"; "FY2026" -> "2026"
  const rangeMatch = /^FY(\d{2})(\d{2})-(\d{2})$/.exec(financialYear);
  if (rangeMatch) return `${rangeMatch[2]}${rangeMatch[3]}`;
  const singleMatch = /^FY(\d{4})$/.exec(financialYear);
  if (singleMatch) return singleMatch[1]!;
  return financialYear.replace(/[^A-Z0-9]/gi, "").toUpperCase();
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
 *
 * Only statutory GST outward documents (`SALES_INVOICE`, `CREDIT_NOTE`) maintain
 * branch-scoped counters with compact branch prefixes (e.g. `HO-I/2627/0001`,
 * `MUM1-C/2627/0001`, <= 16 chars per CGST Rule 46(b)). All other document types
 * are strictly company-wide to avoid collisions against company-wide unique constraints.
 */
export async function allocateDocumentNumber(
  tx: TenantTransaction,
  params: AllocateSequenceParams,
): Promise<AllocatedSequenceResult> {
  let fyStartMonth = params.financialYearStartMonth;
  if (fyStartMonth === undefined) {
    const [company] = await tx
      .select({ financialYearStartMonth: companies.financialYearStartMonth })
      .from(companies)
      .where(
        and(
          eq(companies.organizationId, params.organizationId),
          eq(companies.id, params.companyId),
        ),
      )
      .limit(1);
    fyStartMonth = company?.financialYearStartMonth ?? 4;
  }

  const financialYear = getIndianFinancialYearLabel(params.documentDate, fyStartMonth);
  const isBranchScoped =
    BRANCH_SCOPED_DOC_TYPES.has(params.documentType) && Boolean(params.branchId);
  const effectiveBranchId = isBranchScoped ? params.branchId! : null;

  let prefix = (params.customPrefix ?? DEFAULT_PREFIXES[params.documentType]).toUpperCase();
  let useCompactFy = false;

  if (effectiveBranchId) {
    const [branch] = await tx
      .select({ code: branches.code })
      .from(branches)
      .where(
        and(
          eq(branches.organizationId, params.organizationId),
          eq(branches.companyId, params.companyId),
          eq(branches.id, effectiveBranchId),
        ),
      )
      .limit(1);

    if (!branch) {
      throw new NotFoundError("Branch not found in company");
    }

    const cleanBranchCode = branch.code.replace(/[^A-Z0-9]/gi, "").toUpperCase();
    if (!cleanBranchCode) {
      throw new ConflictError("Branch code must contain alphanumeric characters");
    }

    if (!params.customPrefix) {
      const suffix = params.documentType === "SALES_INVOICE" ? "I" : "C";
      prefix = `${cleanBranchCode}-${suffix}`;
    }
    useCompactFy = true;
  }

  await tx
    .insert(documentSequences)
    .values({
      organizationId: params.organizationId,
      companyId: params.companyId,
      branchId: effectiveBranchId,
      documentType: params.documentType,
      financialYear,
      prefix,
      nextNumber: 1,
      padding: 4,
    })
    .onConflictDoNothing();

  const branchCondition =
    effectiveBranchId === null
      ? isNull(documentSequences.branchId)
      : eq(documentSequences.branchId, effectiveBranchId);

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
  const fySegment = useCompactFy ? compactFySegment(financialYear) : shortFySegment(financialYear);
  const documentNumber = `${seq.prefix}/${fySegment}/${padded}`;

  if (
    effectiveBranchId &&
    (documentNumber.length > 16 || !STATUTORY_DOC_NUMBER_REGEX.test(documentNumber))
  ) {
    throw new ConflictError(
      `Generated statutory document number "${documentNumber}" violates CGST Rule 46(b) (max 16 alphanumeric, "/" or "-" chars)`,
    );
  }

  return {
    documentNumber,
    sequenceNumber: assignedNumber,
    financialYear,
    prefix: seq.prefix,
  };
}
