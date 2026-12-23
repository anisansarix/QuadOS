import Decimal from "decimal.js";
import { and, asc, eq, gte, lt, lte } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import type { DateRangeReportQuery, GlLedgerQuery } from "@/modules/reports/schemas";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { glAccounts, journalEntries, journalLines, parties } from "@/server/db/schema";
import { NotFoundError } from "@/server/http/errors";

export interface TrialBalanceRow {
  glAccountId: string;
  code: string;
  name: string;
  accountType: string;
  systemRole: string | null;
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

export interface TrialBalanceReport {
  companyId: string;
  fromDate: string;
  toDate: string;
  rows: TrialBalanceRow[];
  totalOpeningDebit: string;
  totalOpeningCredit: string;
  totalPeriodDebit: string;
  totalPeriodCredit: string;
  totalClosingDebit: string;
  totalClosingCredit: string;
  isBalanced: boolean;
}

function splitNetDebitCredit(netDebitMinusCredit: Decimal): { debit: Decimal; credit: Decimal } {
  if (netDebitMinusCredit.gt(0)) {
    return { debit: netDebitMinusCredit, credit: new Decimal(0) };
  }
  if (netDebitMinusCredit.lt(0)) {
    return { debit: new Decimal(0), credit: netDebitMinusCredit.abs() };
  }
  return { debit: new Decimal(0), credit: new Decimal(0) };
}

export async function getTrialBalance(
  ctx: TenantContext,
  query: DateRangeReportQuery,
): Promise<TrialBalanceReport> {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const accounts = await tx
      .select()
      .from(glAccounts)
      .where(
        and(
          eq(glAccounts.organizationId, ctx.organizationId),
          eq(glAccounts.companyId, query.companyId),
        ),
      )
      .orderBy(asc(glAccounts.code));

    const lines = await tx
      .select({
        glAccountId: journalLines.glAccountId,
        entryDate: journalEntries.entryDate,
        debit: journalLines.debit,
        credit: journalLines.credit,
      })
      .from(journalLines)
      .innerJoin(
        journalEntries,
        and(
          eq(journalEntries.organizationId, journalLines.organizationId),
          eq(journalEntries.id, journalLines.journalEntryId),
        ),
      )
      .where(
        and(
          eq(journalLines.organizationId, ctx.organizationId),
          eq(journalEntries.companyId, query.companyId),
          lte(journalEntries.entryDate, query.toDate),
        ),
      );

    const accum = new Map<string, { opDr: Decimal; opCr: Decimal; pDr: Decimal; pCr: Decimal }>();
    for (const line of lines) {
      const bucket = accum.get(line.glAccountId) ?? {
        opDr: new Decimal(0),
        opCr: new Decimal(0),
        pDr: new Decimal(0),
        pCr: new Decimal(0),
      };
      const dr = toDecimal(line.debit);
      const cr = toDecimal(line.credit);
      if (line.entryDate < query.fromDate) {
        bucket.opDr = bucket.opDr.plus(dr);
        bucket.opCr = bucket.opCr.plus(cr);
      } else {
        bucket.pDr = bucket.pDr.plus(dr);
        bucket.pCr = bucket.pCr.plus(cr);
      }
      accum.set(line.glAccountId, bucket);
    }

    let totalOpeningDebit = new Decimal(0);
    let totalOpeningCredit = new Decimal(0);
    let totalPeriodDebit = new Decimal(0);
    let totalPeriodCredit = new Decimal(0);
    let totalClosingDebit = new Decimal(0);
    let totalClosingCredit = new Decimal(0);

    const rows: TrialBalanceRow[] = [];
    for (const acct of accounts) {
      const b = accum.get(acct.id);
      if (!b) continue;

      const openingNet = splitNetDebitCredit(b.opDr.minus(b.opCr));
      const closingNet = splitNetDebitCredit(b.opDr.minus(b.opCr).plus(b.pDr).minus(b.pCr));

      totalOpeningDebit = totalOpeningDebit.plus(openingNet.debit);
      totalOpeningCredit = totalOpeningCredit.plus(openingNet.credit);
      totalPeriodDebit = totalPeriodDebit.plus(b.pDr);
      totalPeriodCredit = totalPeriodCredit.plus(b.pCr);
      totalClosingDebit = totalClosingDebit.plus(closingNet.debit);
      totalClosingCredit = totalClosingCredit.plus(closingNet.credit);

      rows.push({
        glAccountId: acct.id,
        code: acct.code,
        name: acct.name,
        accountType: acct.accountType,
        systemRole: acct.systemRole,
        openingDebit: openingNet.debit.toFixed(MONEY_SCALE),
        openingCredit: openingNet.credit.toFixed(MONEY_SCALE),
        periodDebit: b.pDr.toFixed(MONEY_SCALE),
        periodCredit: b.pCr.toFixed(MONEY_SCALE),
        closingDebit: closingNet.debit.toFixed(MONEY_SCALE),
        closingCredit: closingNet.credit.toFixed(MONEY_SCALE),
      });
    }

    return {
      companyId: query.companyId,
      fromDate: query.fromDate,
      toDate: query.toDate,
      rows,
      totalOpeningDebit: totalOpeningDebit.toFixed(MONEY_SCALE),
      totalOpeningCredit: totalOpeningCredit.toFixed(MONEY_SCALE),
      totalPeriodDebit: totalPeriodDebit.toFixed(MONEY_SCALE),
      totalPeriodCredit: totalPeriodCredit.toFixed(MONEY_SCALE),
      totalClosingDebit: totalClosingDebit.toFixed(MONEY_SCALE),
      totalClosingCredit: totalClosingCredit.toFixed(MONEY_SCALE),
      isBalanced:
        totalClosingDebit.equals(totalClosingCredit) &&
        totalPeriodDebit.equals(totalPeriodCredit) &&
        totalOpeningDebit.equals(totalOpeningCredit),
    };
  });
}

export async function getGlAccountLedger(ctx: TenantContext, query: GlLedgerQuery) {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const [account] = await tx
      .select()
      .from(glAccounts)
      .where(
        and(
          eq(glAccounts.organizationId, ctx.organizationId),
          eq(glAccounts.companyId, query.companyId),
          eq(glAccounts.id, query.glAccountId),
        ),
      )
      .limit(1);
    if (!account) throw new NotFoundError("GL account not found in company");

    const priorLines = await tx
      .select({ debit: journalLines.debit, credit: journalLines.credit })
      .from(journalLines)
      .innerJoin(
        journalEntries,
        and(
          eq(journalEntries.organizationId, journalLines.organizationId),
          eq(journalEntries.id, journalLines.journalEntryId),
        ),
      )
      .where(
        and(
          eq(journalLines.organizationId, ctx.organizationId),
          eq(journalEntries.companyId, query.companyId),
          eq(journalLines.glAccountId, query.glAccountId),
          lt(journalEntries.entryDate, query.fromDate),
        ),
      );

    let running = new Decimal(0);
    for (const p of priorLines) {
      running = running.plus(p.debit).minus(p.credit);
    }
    const openingBalance = running;

    const periodRows = await tx
      .select({
        id: journalLines.id,
        entryDate: journalEntries.entryDate,
        entryNumber: journalEntries.entryNumber,
        sourceDocType: journalEntries.sourceDocType,
        narration: journalEntries.narration,
        description: journalLines.description,
        debit: journalLines.debit,
        credit: journalLines.credit,
        partyId: journalLines.partyId,
        partyName: parties.name,
      })
      .from(journalLines)
      .innerJoin(
        journalEntries,
        and(
          eq(journalEntries.organizationId, journalLines.organizationId),
          eq(journalEntries.id, journalLines.journalEntryId),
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
          eq(journalEntries.companyId, query.companyId),
          eq(journalLines.glAccountId, query.glAccountId),
          gte(journalEntries.entryDate, query.fromDate),
          lte(journalEntries.entryDate, query.toDate),
        ),
      )
      .orderBy(
        asc(journalEntries.entryDate),
        asc(journalEntries.createdAt),
        asc(journalLines.lineNumber),
      );

    const entries = periodRows.map((row) => {
      running = running.plus(row.debit).minus(row.credit);
      return {
        id: row.id,
        entryDate: row.entryDate,
        entryNumber: row.entryNumber,
        sourceDocType: row.sourceDocType,
        partyName: row.partyName ?? null,
        description: row.description ?? row.narration ?? "",
        debit: row.debit,
        credit: row.credit,
        runningBalance: running.abs().toFixed(MONEY_SCALE),
        balanceType: running.gte(0) ? ("Dr" as const) : ("Cr" as const),
      };
    });

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        accountType: account.accountType,
      },
      fromDate: query.fromDate,
      toDate: query.toDate,
      openingBalance: openingBalance.abs().toFixed(MONEY_SCALE),
      openingBalanceType: openingBalance.gte(0) ? ("Dr" as const) : ("Cr" as const),
      closingBalance: running.abs().toFixed(MONEY_SCALE),
      closingBalanceType: running.gte(0) ? ("Dr" as const) : ("Cr" as const),
      entries,
    };
  });
}
