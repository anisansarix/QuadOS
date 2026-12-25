import { redirect } from "next/navigation";

import { ThemeCustomizerClient } from "@/app/app/settings/theme/ThemeCustomizerClient";
import { getServerSession } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function ThemeSettingsPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  return <ThemeCustomizerClient />;
}
