import { NextResponse } from "next/server";

import { onboardOrganization, onboardOrganizationSchema } from "@/modules/platform";
import { getServerSession } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { UnauthorizedError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const session = await getServerSession(request.headers);
    if (!session) {
      throw new UnauthorizedError();
    }
    enforceRateLimit(request, {
      bucket: "onboarding",
      limit: 10,
      windowMs: 60_000,
      keySuffix: session.user.id,
    });

    const body = await parseJsonBody(request, onboardOrganizationSchema);
    const result = await onboardOrganization(session.user, session.sessionId, body, requestId);
    return NextResponse.json({ data: result, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
