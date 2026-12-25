import { MembersClient } from "@/app/app/settings/members/MembersClient";
import { Alert } from "@/components/ui/alert";
import { listMembersAndRoles } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function MembersPage() {
  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("member:read")) {
    return (
      <Alert variant="destructive">
        You do not have permission to view organization members and roles.
      </Alert>
    );
  }

  const data = await listMembersAndRoles(ctx);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
          Team &amp; Roles
        </h1>
        <p className="text-sm text-[var(--q-ink-muted)]">
          Manage member access and role-based permissions for this workspace.
        </p>
      </div>
      <MembersClient
        members={data.members}
        roles={data.roles}
        canManage={ctx.permissions.includes("member:manage")}
      />
    </div>
  );
}
