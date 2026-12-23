import { redirect } from "next/navigation";

import { OnboardingForm } from "@/app/onboarding/OnboardingForm";
import { getServerSession } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/sign-in");
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-12">
      <div className="mb-8 space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-950">
          Set up your QuadOS workspace
        </h1>
        <p className="text-sm text-neutral-600">
          Signed in as <span className="font-medium">{session.user.email}</span>. Configure your
          organization, primary company, and GST branch registration.
        </p>
      </div>
      <OnboardingForm />
    </main>
  );
}
