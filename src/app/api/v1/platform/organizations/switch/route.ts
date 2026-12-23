import { NextResponse } from "next/server";

import { switchActiveOrganization, switchOrganizationSchema } from "@/modules/platform";
import { getServerSession } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { UnauthorizedError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const session = await getServerSession(request.headers);
    if (!session) {
      throw new UnauthorizedError();
    }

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
