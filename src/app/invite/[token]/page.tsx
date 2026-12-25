import { InviteAcceptClient } from "@/app/invite/[token]/InviteAcceptClient";
import { QuadOSLogo } from "@/components/brand/QuadOSLogo";
import { previewInvitationByToken } from "@/modules/platform";
import { getServerSession } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await getServerSession();

  let preview: Awaited<ReturnType<typeof previewInvitationByToken>> | null = null;
  try {
    preview = await previewInvitationByToken(token);
  } catch {
    preview = null;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--q-canvas)] px-4 py-12">
      <div className="mb-6">
        <QuadOSLogo tone="dark" size="md" />
      </div>
      <div className="w-full max-w-md">
        <InviteAcceptClient
          token={token}
          preview={preview}
          currentUser={
            session
              ? {
                  name: session.user.name,
                  email: session.user.email,
                }
              : null
          }
        />
      </div>
    </div>
  );
}
