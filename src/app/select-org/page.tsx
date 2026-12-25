import Link from "next/link";
import { redirect } from "next/navigation";

import { OrgPicker } from "@/app/select-org/OrgPicker";
import { QuadOSLogo } from "@/components/brand/QuadOSLogo";
import { listUserOrganizations } from "@/modules/platform";
import { getServerSession } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function SelectOrgPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/sign-in");
  }

  const orgs = await listUserOrganizations(session.user.id);
  if (orgs.length === 0) {
    redirect("/onboarding");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-4 py-12">
      <Link href="/" className="inline-flex items-center self-center">
        <QuadOSLogo tone="dark" size="lg" />
      </Link>
      <OrgPicker organizations={orgs} />
    </main>
  );
}
