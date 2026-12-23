import { redirect } from "next/navigation";

import { OrgPicker } from "@/app/select-org/OrgPicker";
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
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-12">
      <OrgPicker organizations={orgs} />
    </main>
  );
}
