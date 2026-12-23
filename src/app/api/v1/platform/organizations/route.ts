import { NextResponse } from "next/server";

import { listUserOrganizations } from "@/modules/platform";
import { getServerSession } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { UnauthorizedError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const session = await getServerSession(request.headers);
    if (!session) {
      throw new UnauthorizedError();
    }

    const data = await listUserOrganizations(session.user.id);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
