import Decimal from "decimal.js";
import { and, eq, inArray } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import {
  glAccounts,
  journalEntries,
  journalLines,
  type JournalSourceDocType,
} from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, ValidationError } from "@/server/http/errors";

export interface JournalLineInput {
  glAccountId: string;
  partyId?: string | null;
  debit?: Decimal.Value;
  credit?: Decimal.Value;
  description?: string | null;
}

export interface PostJournalEntryInput {
  organizationId: string;
  companyId: string;
  branchId?: string | null;
  entryDate: string;
  sourceDocType: JournalSourceDocType;
  sourceDocId?: string | null;
  narration?: string | null;
  createdByUserId?: string | null;
  lines: JournalLineInput[];
}

export async function resolveSystemGlAccounts(
  tx: TenantTransaction,
  params: { organizationId: string; companyId: string; roles: readonly string[] },
): Promise<Map<string, string>> {
  const uniqueRoles = Array.from(new Set(params.roles));
  if (uniqueRoles.length === 0) return new Map();

  const rows = await tx
    .select({ id: glAccounts.id, systemRole: glAccounts.systemRole })
    .from(glAccounts)
    .where(
      and(
        eq(glAccounts.organizationId, params.organizationId),
        eq(glAccounts.companyId, params.companyId),
        inArray(glAccounts.systemRole, uniqueRoles),
      ),
    );

  const map = new Map<string, string>();
  for (const row of rows) {
    if (row.systemRole) map.set(row.systemRole, row.id);
  }

  for (const role of uniqueRoles) {
    if (!map.has(role)) {
      throw new ConflictError(`Missing required system GL account role: ${role}`);
    }
  }
  return map;
}

/**
 * Post an immutable balanced double-entry journal inside `withTenantTx`.
 * Strictly enforces >= 2 lines and exact Decimal SUM(debit) === SUM(credit) > 0.
 */
export async function postJournalEntry(
  tx: TenantTransaction,
  input: PostJournalEntryInput,
): Promise<{ journalEntryId: string; entryNumber: string; financialYear: string }> {
  if (input.lines.length < 2) {
    throw new ValidationError("Journal entry must contain at least 2 lines");
  }

  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);

  const normalizedLines = input.lines.map((line, index) => {
    const debit = toDecimal(line.debit ?? 0).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
    const credit = toDecimal(line.credit ?? 0).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);

    if (debit.isNegative() || credit.isNegative()) {
      throw new ValidationError(`Journal line ${index + 1}: debit/credit cannot be negative`);
    }
    if (debit.gt(0) && credit.gt(0)) {
      throw new ValidationError(
        `Journal line ${index + 1}: cannot specify both debit and credit on one line`,
      );
    }
    if (debit.isZero() && credit.isZero()) {
      throw new ValidationError(
        `Journal line ${index + 1}: either debit or credit must be greater than zero`,
      );
    }

    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);

    return {
      lineNumber: index + 1,
      glAccountId: line.glAccountId,
      partyId: line.partyId ?? null,
      debit: debit.toFixed(MONEY_SCALE),
      credit: credit.toFixed(MONEY_SCALE),
      description: line.description ?? null,
    };
  });

  if (totalDebit.lte(0) || !totalDebit.equals(totalCredit)) {
    throw new ConflictError(
      `Unbalanced journal entry: debit (${totalDebit.toFixed(MONEY_SCALE)}) != credit (${totalCredit.toFixed(MONEY_SCALE)})`,
    );
  }

  const seq = await allocateDocumentNumber(tx, {
    organizationId: input.organizationId,
    companyId: input.companyId,
    branchId: input.branchId ?? null,
    documentType: "JOURNAL_ENTRY",
    documentDate: input.entryDate,
  });

  const [entry] = await tx
    .insert(journalEntries)
    .values({
      organizationId: input.organizationId,
      companyId: input.companyId,
      branchId: input.branchId ?? null,
      entryNumber: seq.documentNumber,
      entryDate: input.entryDate,
      financialYear: seq.financialYear,
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId ?? null,
      narration: input.narration ?? null,
      totalDebit: totalDebit.toFixed(MONEY_SCALE),
      totalCredit: totalCredit.toFixed(MONEY_SCALE),
      createdByUserId: input.createdByUserId ?? null,
    })
    .returning({ id: journalEntries.id });

  await tx.insert(journalLines).values(
    normalizedLines.map((line) => ({
      organizationId: input.organizationId,
      journalEntryId: entry!.id,
      ...line,
    })),
  );

  return {
    journalEntryId: entry!.id,
    entryNumber: seq.documentNumber,
    financialYear: seq.financialYear,
  };
}
