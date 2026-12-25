import Link from "next/link";
import { redirect } from "next/navigation";

import { OnboardingForm } from "@/app/onboarding/OnboardingForm";
import { QuadOSLogo } from "@/components/brand/QuadOSLogo";
import { getServerSession } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/sign-in");
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-12">
      <div className="mb-8 space-y-4">
        <Link href="/" className="inline-flex items-center">
          <QuadOSLogo tone="dark" size="md" />
        </Link>
        <div className="space-y-1 border-b border-[var(--q-border)] pb-5">
          <h1 className="font-[family-name:var(--q-font-display)] text-3xl font-semibold tracking-[-0.025em] text-[var(--q-ink)]">
            Set up your QuadOS workspace
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Signed in as{" "}
            <span className="font-medium text-[var(--q-ink)]">{session.user.email}</span>. Configure
            your organization, primary company, and GST branch registration.
          </p>
        </div>
      </div>
      <OnboardingForm />
    </main>
  );
}
