import Decimal from "decimal.js";
import { and, desc, eq, inArray } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import type {
  PostOpeningBalanceJournalInput,
  PostOpeningStockInput,
} from "@/modules/accounting/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  glAccounts,
  items,
  journalEntries,
  journalLines,
  journalReversals,
  parties,
  warehouses,
} from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import { recordStockMovement } from "@/server/finance/inventory";
import { resolveSystemGlAccounts } from "@/server/finance/ledger";
import { assertPostingDateAllowed } from "@/server/finance/period-lock";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

export async function listOpeningVouchers(ctx: TenantContext, companyId: string) {
  authorize(ctx, "accounting:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const entries = await tx
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.organizationId, ctx.organizationId),
          eq(journalEntries.companyId, companyId),
          eq(journalEntries.sourceDocType, "OPENING_BALANCE"),
        ),
      )
      .orderBy(desc(journalEntries.entryDate), desc(journalEntries.createdAt));

    if (entries.length === 0) return [];

    const entryIds = entries.map((e) => e.id);
    const lines = await tx
      .select()
      .from(journalLines)
      .where(
        and(
          eq(journalLines.organizationId, ctx.organizationId),
          inArray(journalLines.journalEntryId, entryIds),
        ),
      );

    const linesByEntry = new Map<string, typeof lines>();
    for (const line of lines) {
      const bucket = linesByEntry.get(line.journalEntryId) ?? [];
      bucket.push(line);
      linesByEntry.set(line.journalEntryId, bucket);
    }

    const reversals = await tx
      .select({
        reversedJournalEntryId: journalReversals.reversedJournalEntryId,
        reversingJournalEntryId: journalReversals.reversingJournalEntryId,
        reversalDate: journalReversals.reversalDate,
        reason: journalReversals.reason,
      })
      .from(journalReversals)
      .where(
        and(
          eq(journalReversals.organizationId, ctx.organizationId),
          inArray(journalReversals.reversedJournalEntryId, entryIds),
        ),
      );
    const reversalByEntry = new Map(reversals.map((r) => [r.reversedJournalEntryId, r]));

    return entries.map((entry) => {
      const reversal = reversalByEntry.get(entry.id);
      return {
        ...entry,
        lineCount: linesByEntry.get(entry.id)?.length ?? 0,
        lines: linesByEntry.get(entry.id) ?? [],
        isReversed: Boolean(reversal),
        reversingJournalEntryId: reversal?.reversingJournalEntryId ?? null,
        reversalReason: reversal?.reason ?? null,
      };
    });
  });
}

export async function postOpeningBalanceJournal(
  ctx: TenantContext,
  input: PostOpeningBalanceJournalInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "accounting:write");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "opening_balance.post",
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

        await assertPostingDateAllowed(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          documentDate: input.entryDate,
        });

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
          .select({ id: glAccounts.id })
          .from(glAccounts)
          .where(
            and(
              eq(glAccounts.organizationId, ctx.organizationId),
              eq(glAccounts.companyId, input.companyId),
              inArray(glAccounts.id, uniqueAccountIds),
            ),
          );
        const validAccounts = new Set(accountRows.map((a) => a.id));
        for (const id of uniqueAccountIds) {
          if (!validAccounts.has(id)) {
            throw new NotFoundError(`GL account not found in company: ${id}`);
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
          for (const id of uniquePartyIds) {
            if (!validParties.has(id)) {
              throw new NotFoundError(`Party not found in company: ${id}`);
            }
          }
        }

        let totalDebit = new Decimal(0);
        let totalCredit = new Decimal(0);

        const preparedLines = input.lines.map((l, idx) => {
          const debit = toDecimal(l.debit ?? "0").toDecimalPlaces(
            MONEY_SCALE,
            Decimal.ROUND_HALF_UP,
          );
          const credit = toDecimal(l.credit ?? "0").toDecimalPlaces(
            MONEY_SCALE,
            Decimal.ROUND_HALF_UP,
          );
          if (debit.gt(0) && credit.gt(0)) {
            throw new ValidationError(
              `Line ${idx + 1}: cannot specify both debit and credit on one line`,
            );
          }
          if (debit.lte(0) && credit.lte(0)) {
            throw new ValidationError(
              `Line ${idx + 1}: either debit or credit must be greater than zero`,
            );
          }
          totalDebit = totalDebit.plus(debit);
          totalCredit = totalCredit.plus(credit);
          return {
            lineNumber: idx + 1,
            glAccountId: l.glAccountId,
            partyId: l.partyId ?? null,
            debit: debit.toFixed(MONEY_SCALE),
            credit: credit.toFixed(MONEY_SCALE),
            description: l.description ?? null,
          };
        });

        const diff = totalDebit.minus(totalCredit);
        if (!diff.isZero()) {
          if (input.autoBalanceWithEquity === false) {
            throw new ValidationError(
              `Opening balance journal is unbalanced: debit (${totalDebit.toFixed(MONEY_SCALE)}) != credit (${totalCredit.toFixed(MONEY_SCALE)})`,
            );
          }
          const glMap = await resolveSystemGlAccounts(tx, {
            organizationId: ctx.organizationId,
            companyId: input.companyId,
            roles: ["OPENING_BALANCE_EQUITY"],
          });
          const equityId = glMap.get("OPENING_BALANCE_EQUITY")!;
          if (diff.gt(0)) {
            preparedLines.push({
              lineNumber: preparedLines.length + 1,
              glAccountId: equityId,
              partyId: null,
              debit: "0.0000",
              credit: diff.toFixed(MONEY_SCALE),
              description: "Opening balance equity plug",
            });
            totalCredit = totalCredit.plus(diff);
          } else {
            const absDiff = diff.abs();
            preparedLines.push({
              lineNumber: preparedLines.length + 1,
              glAccountId: equityId,
              partyId: null,
              debit: absDiff.toFixed(MONEY_SCALE),
              credit: "0.0000",
              description: "Opening balance equity plug",
            });
            totalDebit = totalDebit.plus(absDiff);
          }
        }

        if (preparedLines.length < 2 || !totalDebit.equals(totalCredit)) {
          throw new ValidationError("Opening balance entry must have at least 2 balanced lines");
        }

        // Dedicated OPENING_BALANCE sequence (OB/YY-YY/0001) — never touches GST invoice sequence
        const seq = await allocateDocumentNumber(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          branchId: input.branchId ?? null,
          documentType: "OPENING_BALANCE",
          documentDate: input.entryDate,
        });

        const [entry] = await tx
          .insert(journalEntries)
          .values({
            organizationId: ctx.organizationId,
            companyId: input.companyId,
            branchId: input.branchId ?? null,
            entryNumber: seq.documentNumber,
            entryDate: input.entryDate,
            financialYear: seq.financialYear,
            sourceDocType: "OPENING_BALANCE",
            narration: input.narration ?? `Opening Balance Voucher ${seq.documentNumber}`,
            totalDebit: totalDebit.toFixed(MONEY_SCALE),
            totalCredit: totalCredit.toFixed(MONEY_SCALE),
            createdByUserId: ctx.user.id,
          })
          .returning();

        await tx.insert(journalLines).values(
          preparedLines.map((line) => ({
            organizationId: ctx.organizationId,
            journalEntryId: entry!.id,
            ...line,
          })),
        );

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "opening_balance.posted",
          entityType: "journal_entry",
          entityId: entry!.id,
          requestId,
          metadata: {
            voucherNumber: seq.documentNumber,
            totalDebit: totalDebit.toFixed(MONEY_SCALE),
            totalCredit: totalCredit.toFixed(MONEY_SCALE),
            autoBalanced: !diff.isZero(),
          },
        });

        return {
          resourceId: entry!.id,
          result: {
            journalEntryId: entry!.id,
            voucherNumber: seq.documentNumber,
            financialYear: seq.financialYear,
            totalDebit: totalDebit.toFixed(MONEY_SCALE),
            totalCredit: totalCredit.toFixed(MONEY_SCALE),
            lineCount: preparedLines.length,
          },
        };
      },
    }),
  );
}

export async function postOpeningStock(
  ctx: TenantContext,
  input: PostOpeningStockInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "inventory:write");
  authorize(ctx, "accounting:write");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "opening_stock.post",
      idempotencyKey,
      payload: input,
      responseStatus: 201,
      execute: async () => {
        const [company] = await tx
          .select()
          .from(companies)
          .where(
            and(
              eq(companies.organizationId, ctx.organizationId),
              eq(companies.id, input.companyId),
            ),
          )
          .limit(1);
        if (!company) throw new NotFoundError("Company not found");
        if (!company.moduleFlags?.inventory) {
          throw new ConflictError("Inventory module is disabled for this company");
        }

        await assertPostingDateAllowed(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          documentDate: input.entryDate,
        });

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

        const uniqueWhIds = Array.from(new Set(input.lines.map((l) => l.warehouseId)));
        const whRows = await tx
          .select({ id: warehouses.id })
          .from(warehouses)
          .where(
            and(
              eq(warehouses.organizationId, ctx.organizationId),
              eq(warehouses.companyId, input.companyId),
              inArray(warehouses.id, uniqueWhIds),
            ),
          );
        const validWh = new Set(whRows.map((w) => w.id));
        for (const id of uniqueWhIds) {
          if (!validWh.has(id)) {
            throw new NotFoundError(`Warehouse not found in company: ${id}`);
          }
        }

        const uniqueItemIds = Array.from(new Set(input.lines.map((l) => l.itemId)));
        const itemRows = await tx
          .select()
          .from(items)
          .where(
            and(
              eq(items.organizationId, ctx.organizationId),
              eq(items.companyId, input.companyId),
              inArray(items.id, uniqueItemIds),
            ),
          );
        const itemMap = new Map(itemRows.map((i) => [i.id, i]));
        for (const id of uniqueItemIds) {
          const item = itemMap.get(id);
          if (!item) throw new NotFoundError(`Item not found in company: ${id}`);
          if (item.itemType !== "GOODS" || !item.trackInventory) {
            throw new ValidationError(
              `Opening stock requires inventory-tracked GOODS items (invalid: ${item.sku})`,
            );
          }
        }

        const seq = await allocateDocumentNumber(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          branchId: input.branchId ?? null,
          documentType: "OPENING_BALANCE",
          documentDate: input.entryDate,
        });

        const voucherId = crypto.randomUUID();
        let totalValue = new Decimal(0);
        const movementIds: string[] = [];

        for (const line of input.lines) {
          const movement = await recordStockMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: input.companyId,
            warehouseId: line.warehouseId,
            itemId: line.itemId,
            movementDate: input.entryDate,
            sourceDocType: "OPENING_STOCK",
            sourceDocId: voucherId,
            qtyDelta: line.quantity,
            unitCost: line.unitCost,
            createdByUserId: ctx.user.id,
          });
          movementIds.push(movement.entryId);
          totalValue = totalValue.plus(toDecimal(movement.valueDelta));
        }

        let journalEntryId: string | null = null;
        if (totalValue.gt(0)) {
          const glMap = await resolveSystemGlAccounts(tx, {
            organizationId: ctx.organizationId,
            companyId: input.companyId,
            roles: ["INVENTORY", "OPENING_BALANCE_EQUITY"],
          });

          const [entry] = await tx
            .insert(journalEntries)
            .values({
              id: voucherId,
              organizationId: ctx.organizationId,
              companyId: input.companyId,
              branchId: input.branchId ?? null,
              entryNumber: seq.documentNumber,
              entryDate: input.entryDate,
              financialYear: seq.financialYear,
              sourceDocType: "OPENING_BALANCE",
              sourceDocId: voucherId,
              narration: input.narration ?? `Opening Stock Voucher ${seq.documentNumber}`,
              totalDebit: totalValue.toFixed(MONEY_SCALE),
              totalCredit: totalValue.toFixed(MONEY_SCALE),
              createdByUserId: ctx.user.id,
            })
            .returning();
          journalEntryId = entry!.id;

          await tx.insert(journalLines).values([
            {
              organizationId: ctx.organizationId,
              journalEntryId: entry!.id,
              lineNumber: 1,
              glAccountId: glMap.get("INVENTORY")!,
              debit: totalValue.toFixed(MONEY_SCALE),
              credit: "0.0000",
              description: `Opening stock valuation - ${seq.documentNumber}`,
            },
            {
              organizationId: ctx.organizationId,
              journalEntryId: entry!.id,
              lineNumber: 2,
              glAccountId: glMap.get("OPENING_BALANCE_EQUITY")!,
              debit: "0.0000",
              credit: totalValue.toFixed(MONEY_SCALE),
              description: `Opening stock equity - ${seq.documentNumber}`,
            },
          ]);
        }

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "opening_stock.posted",
          entityType: "opening_stock",
          entityId: voucherId,
          requestId,
          metadata: {
            voucherNumber: seq.documentNumber,
            lineCount: input.lines.length,
            totalValue: totalValue.toFixed(MONEY_SCALE),
            journalEntryId,
          },
        });

        return {
          resourceId: voucherId,
          result: {
            voucherId,
            voucherNumber: seq.documentNumber,
            financialYear: seq.financialYear,
            journalEntryId,
            totalValue: totalValue.toFixed(MONEY_SCALE),
            movementCount: movementIds.length,
          },
        };
      },
    }),
  );
}
