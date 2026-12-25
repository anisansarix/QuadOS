import { NextResponse } from "next/server";

import { switchActiveOrganization, switchOrganizationSchema } from "@/modules/platform";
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
      bucket: "mutation",
      limit: 60,
      windowMs: 60_000,
      keySuffix: session.user.id,
    });

    const body = await parseJsonBody(request, switchOrganizationSchema);
    const data = await switchActiveOrganization(
      session.user.id,
      session.sessionId,
      body.organizationId,
      requestId,
    );
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
