import Decimal from "decimal.js";
import { and, asc, eq, inArray } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import {
  glAccounts,
  journalEntries,
  journalLines,
  journalReversals,
  type JournalSourceDocType,
} from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { assertPostingDateAllowed } from "@/server/finance/period-lock";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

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

  await assertPostingDateAllowed(tx, {
    organizationId: input.organizationId,
    companyId: input.companyId,
    documentDate: input.entryDate,
  });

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

function isPgUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * Append-only journal reversal helper.
 * Reads original `journal_lines`, swaps debits <-> credits, posts a balanced
 * `REVERSAL` journal entry, and inserts into `journal_reversals` (never mutates
 * `journal_entries` or `journal_lines`).
 */
export async function postReversingJournalForEntry(
  tx: TenantTransaction,
  params: {
    organizationId: string;
    companyId: string;
    branchId?: string | null;
    originalJournalEntryId: string;
    reversalDate: string;
    reason: string;
    sourceDocId?: string | null;
    createdByUserId?: string | null;
  },
): Promise<{ journalEntryId: string; entryNumber: string; financialYear: string }> {
  const [original] = await tx
    .select()
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.organizationId, params.organizationId),
        eq(journalEntries.companyId, params.companyId),
        eq(journalEntries.id, params.originalJournalEntryId),
      ),
    )
    .limit(1);

  if (!original) {
    throw new NotFoundError("Original journal entry not found");
  }

  const [existingReversal] = await tx
    .select({ id: journalReversals.id })
    .from(journalReversals)
    .where(
      and(
        eq(journalReversals.organizationId, params.organizationId),
        eq(journalReversals.reversedJournalEntryId, original.id),
      ),
    )
    .limit(1);

  if (existingReversal) {
    throw new ConflictError(
      "JOURNAL_ALREADY_REVERSED: This journal entry has already been reversed",
    );
  }

  const originalLines = await tx
    .select()
    .from(journalLines)
    .where(
      and(
        eq(journalLines.organizationId, params.organizationId),
        eq(journalLines.journalEntryId, original.id),
      ),
    )
    .orderBy(asc(journalLines.lineNumber));

  if (originalLines.length < 2) {
    throw new ConflictError("Original journal entry has fewer than 2 lines and cannot be reversed");
  }

  const reversal = await postJournalEntry(tx, {
    organizationId: params.organizationId,
    companyId: params.companyId,
    branchId: params.branchId ?? original.branchId ?? null,
    entryDate: params.reversalDate,
    sourceDocType: "REVERSAL",
    sourceDocId: params.sourceDocId ?? original.id,
    narration: `Reversal of ${original.entryNumber}: ${params.reason}`,
    createdByUserId: params.createdByUserId ?? null,
    lines: originalLines.map((line) => ({
      glAccountId: line.glAccountId,
      partyId: line.partyId,
      // Swap debit <-> credit for exact double-entry reversal.
      debit: line.credit,
      credit: line.debit,
      description: line.description
        ? `Reversal: ${line.description}`
        : `Reversal of ${original.entryNumber}`,
    })),
  });

  try {
    await tx.insert(journalReversals).values({
      organizationId: params.organizationId,
      companyId: params.companyId,
      reversedJournalEntryId: original.id,
      reversingJournalEntryId: reversal.journalEntryId,
      reversalDate: params.reversalDate,
      reason: params.reason,
      reversedByUserId: params.createdByUserId ?? null,
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new ConflictError(
        "JOURNAL_ALREADY_REVERSED: This journal entry has already been reversed",
      );
    }
    throw err;
  }

  return reversal;
}
