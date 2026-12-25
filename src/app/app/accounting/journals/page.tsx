import { JournalsClient } from "@/app/app/accounting/journals/JournalsClient";
import { Alert } from "@/components/ui/alert";
import { formatIstDate } from "@/lib/time";
import { listJournals } from "@/modules/accounting";
import { listGlAccounts, listParties } from "@/modules/masters";
import { listBranches, listCompanies } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function ManualJournalsPage() {
  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("accounting:read")) {
    return (
      <Alert variant="destructive">
        You do not have permission to view accounting journal entries.
      </Alert>
    );
  }

  const companies = await listCompanies(ctx);
  const company = companies[0];
  if (!company) {
    return <Alert>Create a company first before posting manual journal entries.</Alert>;
  }

  const [branches, glAccounts, parties, journals] = await Promise.all([
    listBranches(ctx, company.id),
    listGlAccounts(ctx, { companyId: company.id }),
    listParties(ctx, { companyId: company.id }),
    listJournals(ctx, { companyId: company.id, limit: 100 }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
          Manual Journals &amp; Contra Vouchers
        </h1>
        <p className="text-sm text-[var(--q-ink-muted)]">
          Post capital infusions, salaries, bank charges, tax challans, Cash/Bank transfers, and
          append-only reversals.
        </p>
      </div>
      <JournalsClient
        companyId={company.id}
        branches={branches.map((b) => ({ id: b.id, name: b.name, code: b.code }))}
        glAccounts={glAccounts
          .filter((a) => a.isActive)
          .map((a) => ({
            id: a.id,
            code: a.code,
            name: a.name,
            systemRole: a.systemRole,
            isPaymentAccount: a.isPaymentAccount,
          }))}
        parties={parties.map((p) => ({ id: p.id, name: p.name, partyType: p.partyType }))}
        journals={journals.map((j) => ({
          id: j.id,
          entryNumber: j.entryNumber,
          entryDate: j.entryDate,
          sourceDocType: j.sourceDocType,
          narration: j.narration,
          totalDebit: j.totalDebit,
          isReversed: j.isReversed,
          reversalReason: j.reversalReason,
        }))}
        todayIst={formatIstDate(new Date())}
        canPost={ctx.permissions.includes("accounting:post")}
      />
    </div>
  );
}
