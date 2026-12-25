import { SecurityClient } from "@/app/app/settings/security/SecurityClient";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function SecuritySettingsPage() {
  const [ctx, session] = await Promise.all([requireTenantContext(), getServerSession()]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
          Security &amp; 2FA
        </h1>
        <p className="text-sm text-[var(--q-ink-muted)]">
          Manage email verification and authenticator-based two-factor protection for your account.
        </p>
      </div>
      <SecurityClient
        userEmail={ctx.user.email}
        roleSlug={ctx.role.slug}
        emailVerified={Boolean(session?.user.emailVerified)}
        twoFactorEnabled={Boolean(session?.user.twoFactorEnabled)}
      />
    </div>
  );
}
