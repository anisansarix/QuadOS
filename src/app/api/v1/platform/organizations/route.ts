import { NextResponse } from "next/server";

import { listUserOrganizations } from "@/modules/platform";
import { getServerSession } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { UnauthorizedError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const session = await getServerSession(request.headers);
    if (!session) {
      throw new UnauthorizedError();
    }
    enforceRateLimit(request, {
      bucket: "read",
      limit: 120,
      windowMs: 60_000,
      keySuffix: session.user.id,
    });

    const data = await listUserOrganizations(session.user.id);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
