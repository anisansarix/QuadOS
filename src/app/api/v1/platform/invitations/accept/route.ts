import { NextResponse } from "next/server";

import {
  acceptInvitationExistingSchema,
  acceptInvitationForExistingUser,
  acceptInvitationRegisterSchema,
  registerAndAcceptInvitation,
} from "@/modules/platform";
import { getServerSession } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    enforceRateLimit(request, {
      bucket: "invitations:accept",
      limit: 20,
      windowMs: 60_000,
    });

    const rawBody = await request.json();
    const session = await getServerSession(request.headers);

    if (session) {
      const parsed = acceptInvitationExistingSchema.parse(rawBody);
      const accepted = await acceptInvitationForExistingUser(
        session.user,
        session.sessionId,
        parsed.token,
        requestId,
      );
      return NextResponse.json({ data: accepted });
    }

    const parsed = acceptInvitationRegisterSchema.parse(rawBody);
    const result = await registerAndAcceptInvitation(parsed, requestId);
    const response = NextResponse.json({
      data: {
        organizationId: result.organizationId,
        membershipId: result.membershipId,
        roleId: result.roleId,
      },
    });
    for (const cookie of result.setCookies) {
      response.headers.append("set-cookie", cookie);
    }
    return response;
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
