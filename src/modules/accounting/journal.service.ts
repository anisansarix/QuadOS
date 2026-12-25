import Decimal from "decimal.js";
import { and, asc, desc, eq, gte, ilike, inArray, lt, lte, or } from "drizzle-orm";

import { toDecimal } from "@/lib/money";
import { buildPaginatedResult, decodeCursor, type PaginatedResult } from "@/lib/pagination";
import type {
  CreateManualJournalInput,
  ListJournalsQuery,
  ReverseJournalInput,
} from "@/modules/accounting/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  glAccounts,
  journalEntries,
  journalLines,
  journalReversals,
  parties,
  stockLedgerEntries,
} from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import { recordStockMovement } from "@/server/finance/inventory";
import { postJournalEntry, postReversingJournalForEntry } from "@/server/finance/ledger";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

const DIRECT_REVERSIBLE_TYPES = new Set(["MANUAL", "CONTRA", "OPENING_BALANCE"]);

export async function listJournals(ctx: TenantContext, query: ListJournalsQuery) {
  authorize(ctx, "accounting:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [
      eq(journalEntries.organizationId, ctx.organizationId),
      eq(journalEntries.companyId, query.companyId),
    ];
    if (query.sourceDocType) {
      conditions.push(eq(journalEntries.sourceDocType, query.sourceDocType));
    }
    if (query.fromDate) {
      conditions.push(gte(journalEntries.entryDate, query.fromDate));
    }
    if (query.toDate) {
      conditions.push(lte(journalEntries.entryDate, query.toDate));
    }

    const entries = await tx
      .select()
      .from(journalEntries)
      .where(and(...conditions))
      .orderBy(desc(journalEntries.entryDate), desc(journalEntries.createdAt))
      .limit(query.limit);

    if (entries.length === 0) return [];

    const entryIds = entries.map((e) => e.id);
    const [lines, reversalsAsOriginal, reversalsAsReversing] = await Promise.all([
      tx
        .select({
          id: journalLines.id,
          journalEntryId: journalLines.journalEntryId,
          lineNumber: journalLines.lineNumber,
          glAccountId: journalLines.glAccountId,
          glAccountCode: glAccounts.code,
          glAccountName: glAccounts.name,
          partyId: journalLines.partyId,
          partyName: parties.name,
          debit: journalLines.debit,
          credit: journalLines.credit,
          description: journalLines.description,
        })
        .from(journalLines)
        .innerJoin(
          glAccounts,
          and(
            eq(glAccounts.organizationId, journalLines.organizationId),
            eq(glAccounts.id, journalLines.glAccountId),
          ),
        )
        .leftJoin(
          parties,
          and(
            eq(parties.organizationId, journalLines.organizationId),
            eq(parties.id, journalLines.partyId),
          ),
        )
        .where(
          and(
            eq(journalLines.organizationId, ctx.organizationId),
            inArray(journalLines.journalEntryId, entryIds),
          ),
        )
        .orderBy(asc(journalLines.lineNumber)),
      tx
        .select()
        .from(journalReversals)
        .where(
          and(
            eq(journalReversals.organizationId, ctx.organizationId),
            inArray(journalReversals.reversedJournalEntryId, entryIds),
          ),
        ),
      tx
        .select()
        .from(journalReversals)
        .where(
          and(
            eq(journalReversals.organizationId, ctx.organizationId),
            inArray(journalReversals.reversingJournalEntryId, entryIds),
          ),
        ),
    ]);

    const linesByEntry = new Map<string, typeof lines>();
    for (const line of lines) {
      const bucket = linesByEntry.get(line.journalEntryId) ?? [];
      bucket.push(line);
      linesByEntry.set(line.journalEntryId, bucket);
    }

    const reversedMap = new Map(reversalsAsOriginal.map((r) => [r.reversedJournalEntryId, r]));
    const reversingMap = new Map(reversalsAsReversing.map((r) => [r.reversingJournalEntryId, r]));

    return entries.map((entry) => {
      const rev = reversedMap.get(entry.id);
      const revOf = reversingMap.get(entry.id);
      return {
        ...entry,
        lines: linesByEntry.get(entry.id) ?? [],
        isReversed: Boolean(rev),
        reversingJournalEntryId: rev?.reversingJournalEntryId ?? null,
        reversalReason: rev?.reason ?? null,
        reversalDate: rev?.reversalDate ?? null,
        reversedJournalEntryId: revOf?.reversedJournalEntryId ?? null,
      };
    });
  });
}

export async function listJournalsPaginated(
  ctx: TenantContext,
  query: ListJournalsQuery & { cursor?: string; search?: string },
): Promise<PaginatedResult<typeof journalEntries.$inferSelect>> {
  authorize(ctx, "accounting:read");
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [
      eq(journalEntries.organizationId, ctx.organizationId),
      eq(journalEntries.companyId, query.companyId),
    ];
    if (query.sourceDocType) conditions.push(eq(journalEntries.sourceDocType, query.sourceDocType));
    if (query.fromDate) conditions.push(gte(journalEntries.entryDate, query.fromDate));
    if (query.toDate) conditions.push(lte(journalEntries.entryDate, query.toDate));
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(ilike(journalEntries.entryNumber, pattern), ilike(journalEntries.narration, pattern))!,
      );
    }
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c.entryDate || !c.createdAt || !c.id) {
        throw new ValidationError("INVALID_CURSOR: Missing journal cursor fields");
      }
      const cCreated = new Date(c.createdAt);
      if (Number.isNaN(cCreated.getTime())) {
        throw new ValidationError("INVALID_CURSOR: Invalid createdAt");
      }
      conditions.push(
        or(
          lt(journalEntries.entryDate, c.entryDate),
          and(eq(journalEntries.entryDate, c.entryDate), lt(journalEntries.createdAt, cCreated)),
          and(
            eq(journalEntries.entryDate, c.entryDate),
            eq(journalEntries.createdAt, cCreated),
            lt(journalEntries.id, c.id),
          ),
        )!,
      );
    }

    const rows = await tx
      .select()
      .from(journalEntries)
      .where(and(...conditions))
      .orderBy(
        desc(journalEntries.entryDate),
        desc(journalEntries.createdAt),
        desc(journalEntries.id),
      )
      .limit(limit + 1);

    return buildPaginatedResult(rows, limit, (last) => ({
      entryDate: last.entryDate,
      createdAt: last.createdAt.toISOString(),
      id: last.id,
    }));
  });
}

export async function getJournalById(ctx: TenantContext, journalEntryId: string) {
  authorize(ctx, "accounting:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const [entry] = await tx
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.organizationId, ctx.organizationId),
          eq(journalEntries.id, journalEntryId),
        ),
      )
      .limit(1);

    if (!entry) throw new NotFoundError("Journal entry not found");

    const [lines, revAsOrig, revAsNew] = await Promise.all([
      tx
        .select({
          id: journalLines.id,
          lineNumber: journalLines.lineNumber,
          glAccountId: journalLines.glAccountId,
          glAccountCode: glAccounts.code,
          glAccountName: glAccounts.name,
          partyId: journalLines.partyId,
          partyName: parties.name,
          debit: journalLines.debit,
          credit: journalLines.credit,
          description: journalLines.description,
        })
        .from(journalLines)
        .innerJoin(
          glAccounts,
          and(
            eq(glAccounts.organizationId, journalLines.organizationId),
            eq(glAccounts.id, journalLines.glAccountId),
          ),
        )
        .leftJoin(
          parties,
          and(
            eq(parties.organizationId, journalLines.organizationId),
            eq(parties.id, journalLines.partyId),
          ),
        )
        .where(
          and(
            eq(journalLines.organizationId, ctx.organizationId),
            eq(journalLines.journalEntryId, entry.id),
          ),
        )
        .orderBy(asc(journalLines.lineNumber)),
      tx
        .select()
        .from(journalReversals)
        .where(
          and(
            eq(journalReversals.organizationId, ctx.organizationId),
            eq(journalReversals.reversedJournalEntryId, entry.id),
          ),
        )
        .limit(1),
      tx
        .select()
        .from(journalReversals)
        .where(
          and(
            eq(journalReversals.organizationId, ctx.organizationId),
            eq(journalReversals.reversingJournalEntryId, entry.id),
          ),
        )
        .limit(1),
    ]);

    return {
      ...entry,
      lines,
      isReversed: revAsOrig.length > 0,
      reversingJournalEntryId: revAsOrig[0]?.reversingJournalEntryId ?? null,
      reversalReason: revAsOrig[0]?.reason ?? null,
      reversalDate: revAsOrig[0]?.reversalDate ?? null,
      reversedJournalEntryId: revAsNew[0]?.reversedJournalEntryId ?? null,
    };
  });
}

export async function createManualJournal(
  ctx: TenantContext,
  input: CreateManualJournalInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "accounting:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "manual_journal.post",
      idempotencyKey,
      payload: input,
      responseStatus: 201,
      execute: async () => {
        const [company] = await tx
          .select({ id: companies.id })
          .from(companies)
          .where(
            and(
              eq(companies.organizationId, ctx.organizationId),
              eq(companies.id, input.companyId),
            ),
          )
          .limit(1);
        if (!company) throw new NotFoundError("Company not found");

        if (input.branchId) {
          const [branch] = await tx
            .select({ id: branches.id })
            .from(branches)
            .where(
              and(
                eq(branches.organizationId, ctx.organizationId),
                eq(branches.companyId, input.companyId),
                eq(branches.id, input.branchId),
              ),
            )
            .limit(1);
          if (!branch) throw new NotFoundError("Branch not found in company");
        }

        const uniqueAccountIds = Array.from(new Set(input.lines.map((l) => l.glAccountId)));
        const accountRows = await tx
          .select({
            id: glAccounts.id,
            code: glAccounts.code,
            name: glAccounts.name,
            systemRole: glAccounts.systemRole,
            isActive: glAccounts.isActive,
            isPaymentAccount: glAccounts.isPaymentAccount,
          })
          .from(glAccounts)
          .where(
            and(
              eq(glAccounts.organizationId, ctx.organizationId),
              eq(glAccounts.companyId, input.companyId),
              inArray(glAccounts.id, uniqueAccountIds),
            ),
          );
        const accountMap = new Map(accountRows.map((a) => [a.id, a]));

        for (const id of uniqueAccountIds) {
          const acct = accountMap.get(id);
          if (!acct) throw new NotFoundError(`GL account not found in company: ${id}`);
          if (!acct.isActive) {
            throw new ValidationError(`GL account ${acct.code} (${acct.name}) is inactive`);
          }
        }

        if (input.voucherType === "CONTRA") {
          if (uniqueAccountIds.length < 2) {
            throw new ValidationError(
              "CONTRA_REQUIRES_PAYMENT_ACCOUNTS: Contra transfer must involve at least two distinct Cash/Bank accounts",
            );
          }
          for (const line of input.lines) {
            const acct = accountMap.get(line.glAccountId)!;
            if (!acct.isPaymentAccount) {
              throw new ValidationError(
                `CONTRA_REQUIRES_PAYMENT_ACCOUNTS: Account ${acct.code} (${acct.name}) is not a Cash/Bank payment account`,
              );
            }
          }
        }

        const uniquePartyIds = Array.from(
          new Set(input.lines.map((l) => l.partyId).filter((id): id is string => Boolean(id))),
        );
        if (uniquePartyIds.length > 0) {
          const partyRows = await tx
            .select({ id: parties.id })
            .from(parties)
            .where(
              and(
                eq(parties.organizationId, ctx.organizationId),
                eq(parties.companyId, input.companyId),
                inArray(parties.id, uniquePartyIds),
              ),
            );
          const validParties = new Set(partyRows.map((p) => p.id));
          for (const pid of uniquePartyIds) {
            if (!validParties.has(pid)) {
              throw new NotFoundError(`Party not found in company: ${pid}`);
            }
          }
        }

        if (input.voucherType === "MANUAL") {
          for (const [idx, line] of input.lines.entries()) {
            const acct = accountMap.get(line.glAccountId)!;
            if ((acct.systemRole === "AR" || acct.systemRole === "AP") && !line.partyId) {
              throw new ValidationError(
                `PARTY_REQUIRED_FOR_AR_AP: Line ${idx + 1} (${acct.code}) requires a party so Party Ledger reconciles with Trial Balance`,
              );
            }
          }
        }

        const posted = await postJournalEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          branchId: input.branchId ?? null,
          entryDate: input.entryDate,
          sourceDocType: input.voucherType,
          narration: input.narration,
          createdByUserId: ctx.user.id,
          lines: input.lines.map((line) => ({
            glAccountId: line.glAccountId,
            partyId: line.partyId ?? null,
            debit: line.debit,
            credit: line.credit,
            description: line.description ?? null,
          })),
        });

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action:
            input.voucherType === "CONTRA" ? "journal.contra_posted" : "journal.manual_posted",
          entityType: "journal_entry",
          entityId: posted.journalEntryId,
          requestId,
          metadata: {
            entryNumber: posted.entryNumber,
            voucherType: input.voucherType,
            entryDate: input.entryDate,
            narration: input.narration,
          },
        });

        return {
          resourceId: posted.journalEntryId,
          result: posted,
        };
      },
    }),
  );
}

export async function reverseJournalEntry(
  ctx: TenantContext,
  journalEntryId: string,
  input: ReverseJournalInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "accounting:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "journal.reverse",
      idempotencyKey,
      payload: { journalEntryId, ...input },
      responseStatus: 201,
      execute: async () => {
        // Plain SELECT (no FOR UPDATE) because `quados_app` intentionally has no UPDATE privilege on `journal_entries`.
        const [entry] = await tx
          .select()
          .from(journalEntries)
          .where(
            and(
              eq(journalEntries.organizationId, ctx.organizationId),
              eq(journalEntries.id, journalEntryId),
            ),
          )
          .limit(1);

        if (!entry) throw new NotFoundError("Journal entry not found");

        if (!DIRECT_REVERSIBLE_TYPES.has(entry.sourceDocType)) {
          throw new ConflictError(
            `USE_SOURCE_DOCUMENT_VOID_WORKFLOW: Cannot directly reverse a ${entry.sourceDocType} journal entry. Use the source document's void workflow instead.`,
          );
        }

        if (input.reversalDate < entry.entryDate) {
          throw new ValidationError(
            `Reversal date (${input.reversalDate}) cannot be earlier than original entry date (${entry.entryDate})`,
          );
        }

        // If reversing an Opening Stock voucher, reverse the linked stock ledger entries too.
        if (entry.sourceDocType === "OPENING_BALANCE" && entry.sourceDocId) {
          const stockRows = await tx
            .select()
            .from(stockLedgerEntries)
            .where(
              and(
                eq(stockLedgerEntries.organizationId, ctx.organizationId),
                eq(stockLedgerEntries.sourceDocType, "OPENING_STOCK"),
                eq(stockLedgerEntries.sourceDocId, entry.sourceDocId),
              ),
            );

          for (const row of stockRows) {
            await recordStockMovement(tx, {
              organizationId: ctx.organizationId,
              companyId: entry.companyId,
              warehouseId: row.warehouseId,
              itemId: row.itemId,
              movementDate: input.reversalDate,
              sourceDocType: "REVERSAL",
              sourceDocId: entry.id,
              sourceLineId: row.id,
              qtyDelta: toDecimal(row.qtyDelta).negated(),
              unitCost: toDecimal(row.unitCost),
              allowNegativeStock: false,
              createdByUserId: ctx.user.id,
            });
          }
        }

        const reversal = await postReversingJournalForEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: entry.companyId,
          branchId: entry.branchId,
          originalJournalEntryId: entry.id,
          reversalDate: input.reversalDate,
          reason: input.reason,
          sourceDocId: entry.id,
          createdByUserId: ctx.user.id,
        });

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "journal.reversed",
          entityType: "journal_entry",
          entityId: entry.id,
          requestId,
          metadata: {
            originalEntryNumber: entry.entryNumber,
            reversingEntryId: reversal.journalEntryId,
            reversingEntryNumber: reversal.entryNumber,
            reversalDate: input.reversalDate,
            reason: input.reason,
          },
        });

        return {
          resourceId: reversal.journalEntryId,
          result: {
            reversedJournalEntryId: entry.id,
            reversingJournalEntryId: reversal.journalEntryId,
            reversingEntryNumber: reversal.entryNumber,
            reversalDate: input.reversalDate,
            reason: input.reason,
            totalReversed: new Decimal(entry.totalDebit).toFixed(4),
          },
        };
      },
    }),
  );
}
