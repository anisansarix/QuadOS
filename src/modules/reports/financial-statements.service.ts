import Decimal from "decimal.js";
import { and, asc, eq, gte, lte } from "drizzle-orm";

import { serializeCsv } from "@/lib/csv";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import type { BalanceSheetQuery, DateRangeReportQuery } from "@/modules/reports/schemas";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { companies, glAccounts, journalEntries, journalLines } from "@/server/db/schema";
import { NotFoundError } from "@/server/http/errors";

export const FINANCIAL_STATEMENT_DISCLAIMER =
  "Unaudited management statement generated from QuadOS double-entry journals. Verify adjustments, depreciation, and statutory provisions with a Chartered Accountant.";

export interface StatementAccountRow {
  glAccountId: string;
  code: string;
  name: string;
  accountType: string;
  systemRole: string | null;
  amount: string;
}

export interface ProfitAndLossReport {
  companyId: string;
  fromDate: string;
  toDate: string;
  disclaimer: string;
  operatingRevenue: StatementAccountRow[];
  otherIncome: StatementAccountRow[];
  totalOperatingRevenue: string;
  totalOtherIncome: string;
  totalIncome: string;
  directExpenses: StatementAccountRow[];
  operatingExpenses: StatementAccountRow[];
  totalDirectExpenses: string;
  totalOperatingExpenses: string;
  totalExpenses: string;
  grossProfit: string;
  netProfit: string;
}

export interface BalanceSheetReport {
  companyId: string;
  asOfDate: string;
  currentFyStartDate: string;
  financialYear: string;
  disclaimer: string;
  assets: StatementAccountRow[];
  totalAssets: string;
  liabilities: StatementAccountRow[];
  totalLiabilities: string;
  equity: StatementAccountRow[];
  priorPeriodsEarnings: string;
  currentFyNetProfit: string;
  retainedEarningsTotal: string;
  totalEquity: string;
  totalLiabilitiesAndEquity: string;
  difference: string;
  isBalanced: boolean;
}

function getFyStartAndLabel(
  asOfIso: string,
  fyStartMonth: number,
): {
  fyStartDate: string;
  financialYear: string;
} {
  const [yStr, mStr] = asOfIso.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const startYear = month >= fyStartMonth ? year : year - 1;
  const paddedMonth = String(fyStartMonth).padStart(2, "0");
  const endYearShort = String(startYear + 1).slice(-2);
  return {
    fyStartDate: `${startYear}-${paddedMonth}-01`,
    financialYear: `FY${startYear}-${endYearShort}`,
  };
}

export async function getProfitAndLoss(
  ctx: TenantContext,
  query: DateRangeReportQuery,
): Promise<ProfitAndLossReport> {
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
          gte(journalEntries.entryDate, query.fromDate),
          lte(journalEntries.entryDate, query.toDate),
        ),
      );

    const sums = new Map<string, { dr: Decimal; cr: Decimal }>();
    for (const l of lines) {
      const curr = sums.get(l.glAccountId) ?? { dr: new Decimal(0), cr: new Decimal(0) };
      curr.dr = curr.dr.plus(l.debit);
      curr.cr = curr.cr.plus(l.credit);
      sums.set(l.glAccountId, curr);
    }

    const operatingRevenue: StatementAccountRow[] = [];
    const otherIncome: StatementAccountRow[] = [];
    const directExpenses: StatementAccountRow[] = [];
    const operatingExpenses: StatementAccountRow[] = [];

    let totalOperatingRevenue = new Decimal(0);
    let totalOtherIncome = new Decimal(0);
    let totalDirectExpenses = new Decimal(0);
    let totalOperatingExpenses = new Decimal(0);

    for (const acct of accounts) {
      const s = sums.get(acct.id);
      if (!s) continue;

      if (acct.accountType === "INCOME") {
        const net = s.cr.minus(s.dr);
        if (net.isZero()) continue;
        const row: StatementAccountRow = {
          glAccountId: acct.id,
          code: acct.code,
          name: acct.name,
          accountType: acct.accountType,
          systemRole: acct.systemRole,
          amount: net.toFixed(MONEY_SCALE),
        };
        if (acct.systemRole === "SALES" || acct.systemRole === "SERVICE_REVENUE") {
          operatingRevenue.push(row);
          totalOperatingRevenue = totalOperatingRevenue.plus(net);
        } else {
          otherIncome.push(row);
          totalOtherIncome = totalOtherIncome.plus(net);
        }
      } else if (acct.accountType === "EXPENSE") {
        const net = s.dr.minus(s.cr);
        if (net.isZero()) continue;
        const row: StatementAccountRow = {
          glAccountId: acct.id,
          code: acct.code,
          name: acct.name,
          accountType: acct.accountType,
          systemRole: acct.systemRole,
          amount: net.toFixed(MONEY_SCALE),
        };
        if (acct.systemRole === "COGS" || acct.systemRole === "PURCHASE_EXPENSE") {
          directExpenses.push(row);
          totalDirectExpenses = totalDirectExpenses.plus(net);
        } else {
          operatingExpenses.push(row);
          totalOperatingExpenses = totalOperatingExpenses.plus(net);
        }
      }
    }

    const totalIncome = totalOperatingRevenue.plus(totalOtherIncome);
    const totalExpenses = totalDirectExpenses.plus(totalOperatingExpenses);
    const grossProfit = totalOperatingRevenue.minus(totalDirectExpenses);
    const netProfit = totalIncome.minus(totalExpenses);

    return {
      companyId: query.companyId,
      fromDate: query.fromDate,
      toDate: query.toDate,
      disclaimer: FINANCIAL_STATEMENT_DISCLAIMER,
      operatingRevenue,
      otherIncome,
      totalOperatingRevenue: totalOperatingRevenue.toFixed(MONEY_SCALE),
      totalOtherIncome: totalOtherIncome.toFixed(MONEY_SCALE),
      totalIncome: totalIncome.toFixed(MONEY_SCALE),
      directExpenses,
      operatingExpenses,
      totalDirectExpenses: totalDirectExpenses.toFixed(MONEY_SCALE),
      totalOperatingExpenses: totalOperatingExpenses.toFixed(MONEY_SCALE),
      totalExpenses: totalExpenses.toFixed(MONEY_SCALE),
      grossProfit: grossProfit.toFixed(MONEY_SCALE),
      netProfit: netProfit.toFixed(MONEY_SCALE),
    };
  });
}

export async function getBalanceSheet(
  ctx: TenantContext,
  query: BalanceSheetQuery,
): Promise<BalanceSheetReport> {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const [company] = await tx
      .select({ financialYearStartMonth: companies.financialYearStartMonth })
      .from(companies)
      .where(
        and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, query.companyId)),
      )
      .limit(1);
    if (!company) throw new NotFoundError("Company not found");

    const { fyStartDate, financialYear } = getFyStartAndLabel(
      query.asOfDate,
      company.financialYearStartMonth || 4,
    );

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
    const acctTypeById = new Map(accounts.map((a) => [a.id, a.accountType]));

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
          lte(journalEntries.entryDate, query.asOfDate),
        ),
      );

    const bsSums = new Map<string, { dr: Decimal; cr: Decimal }>();
    let priorPeriodsEarnings = new Decimal(0);
    let currentFyNetProfit = new Decimal(0);

    for (const l of lines) {
      const type = acctTypeById.get(l.glAccountId);
      const dr = toDecimal(l.debit);
      const cr = toDecimal(l.credit);

      if (type === "INCOME" || type === "EXPENSE") {
        const profitImpact = cr.minus(dr);
        if (l.entryDate < fyStartDate) {
          priorPeriodsEarnings = priorPeriodsEarnings.plus(profitImpact);
        } else {
          currentFyNetProfit = currentFyNetProfit.plus(profitImpact);
        }
      } else {
        const curr = bsSums.get(l.glAccountId) ?? { dr: new Decimal(0), cr: new Decimal(0) };
        curr.dr = curr.dr.plus(dr);
        curr.cr = curr.cr.plus(cr);
        bsSums.set(l.glAccountId, curr);
      }
    }

    const assets: StatementAccountRow[] = [];
    const liabilities: StatementAccountRow[] = [];
    const equity: StatementAccountRow[] = [];

    let totalAssets = new Decimal(0);
    let totalLiabilities = new Decimal(0);
    let baseEquity = new Decimal(0);

    for (const acct of accounts) {
      const s = bsSums.get(acct.id);
      if (!s) continue;

      if (acct.accountType === "ASSET") {
        const net = s.dr.minus(s.cr);
        if (net.isZero()) continue;
        assets.push({
          glAccountId: acct.id,
          code: acct.code,
          name: acct.name,
          accountType: acct.accountType,
          systemRole: acct.systemRole,
          amount: net.toFixed(MONEY_SCALE),
        });
        totalAssets = totalAssets.plus(net);
      } else if (acct.accountType === "LIABILITY") {
        const net = s.cr.minus(s.dr);
        if (net.isZero()) continue;
        liabilities.push({
          glAccountId: acct.id,
          code: acct.code,
          name: acct.name,
          accountType: acct.accountType,
          systemRole: acct.systemRole,
          amount: net.toFixed(MONEY_SCALE),
        });
        totalLiabilities = totalLiabilities.plus(net);
      } else if (acct.accountType === "EQUITY") {
        const net = s.cr.minus(s.dr);
        if (net.isZero()) continue;
        equity.push({
          glAccountId: acct.id,
          code: acct.code,
          name: acct.name,
          accountType: acct.accountType,
          systemRole: acct.systemRole,
          amount: net.toFixed(MONEY_SCALE),
        });
        baseEquity = baseEquity.plus(net);
      }
    }

    const retainedEarningsTotal = priorPeriodsEarnings.plus(currentFyNetProfit);
    const totalEquity = baseEquity.plus(retainedEarningsTotal);
    const totalLiabilitiesAndEquity = totalLiabilities.plus(totalEquity);
    const difference = totalAssets.minus(totalLiabilitiesAndEquity);

    return {
      companyId: query.companyId,
      asOfDate: query.asOfDate,
      currentFyStartDate: fyStartDate,
      financialYear,
      disclaimer: FINANCIAL_STATEMENT_DISCLAIMER,
      assets,
      totalAssets: totalAssets.toFixed(MONEY_SCALE),
      liabilities,
      totalLiabilities: totalLiabilities.toFixed(MONEY_SCALE),
      equity,
      priorPeriodsEarnings: priorPeriodsEarnings.toFixed(MONEY_SCALE),
      currentFyNetProfit: currentFyNetProfit.toFixed(MONEY_SCALE),
      retainedEarningsTotal: retainedEarningsTotal.toFixed(MONEY_SCALE),
      totalEquity: totalEquity.toFixed(MONEY_SCALE),
      totalLiabilitiesAndEquity: totalLiabilitiesAndEquity.toFixed(MONEY_SCALE),
      difference: difference.toFixed(MONEY_SCALE),
      isBalanced: difference.isZero(),
    };
  });
}

export function formatProfitAndLossCsv(report: ProfitAndLossReport): string {
  const rows: Array<[string, string, string, { value: string; numeric: boolean }]> = [];
  for (const r of report.operatingRevenue) {
    rows.push(["Operating Revenue", r.code, r.name, { value: r.amount, numeric: true }]);
  }
  for (const r of report.otherIncome) {
    rows.push(["Other Income", r.code, r.name, { value: r.amount, numeric: true }]);
  }
  rows.push(["Summary", "", "Total Income", { value: report.totalIncome, numeric: true }]);
  for (const r of report.directExpenses) {
    rows.push(["Direct Expenses", r.code, r.name, { value: r.amount, numeric: true }]);
  }
  rows.push(["Summary", "", "Gross Profit", { value: report.grossProfit, numeric: true }]);
  for (const r of report.operatingExpenses) {
    rows.push(["Operating Expenses", r.code, r.name, { value: r.amount, numeric: true }]);
  }
  rows.push(["Summary", "", "Total Expenses", { value: report.totalExpenses, numeric: true }]);
  rows.push(["Summary", "", "Net Profit / Loss", { value: report.netProfit, numeric: true }]);

  return serializeCsv(["Section", "Account Code", "Account Name", "Amount (INR)"], rows, {
    includeBom: true,
  });
}

export function formatBalanceSheetCsv(report: BalanceSheetReport): string {
  const rows: Array<[string, string, string, { value: string; numeric: boolean }]> = [];
  for (const r of report.assets) {
    rows.push(["Assets", r.code, r.name, { value: r.amount, numeric: true }]);
  }
  rows.push(["Summary", "", "Total Assets", { value: report.totalAssets, numeric: true }]);
  for (const r of report.liabilities) {
    rows.push(["Liabilities", r.code, r.name, { value: r.amount, numeric: true }]);
  }
  rows.push([
    "Summary",
    "",
    "Total Liabilities",
    { value: report.totalLiabilities, numeric: true },
  ]);
  for (const r of report.equity) {
    rows.push(["Equity", r.code, r.name, { value: r.amount, numeric: true }]);
  }
  rows.push([
    "Equity",
    "",
    "Prior Periods Retained Earnings",
    { value: report.priorPeriodsEarnings, numeric: true },
  ]);
  rows.push([
    "Equity",
    "",
    `Current FY Net Profit (${report.financialYear})`,
    { value: report.currentFyNetProfit, numeric: true },
  ]);
  rows.push(["Summary", "", "Total Equity", { value: report.totalEquity, numeric: true }]);
  rows.push([
    "Summary",
    "",
    "Total Liabilities & Equity",
    { value: report.totalLiabilitiesAndEquity, numeric: true },
  ]);

  return serializeCsv(["Section", "Account Code", "Account Name", "Amount (INR)"], rows, {
    includeBom: true,
  });
}
