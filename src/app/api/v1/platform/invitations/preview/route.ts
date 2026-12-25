import { NextResponse } from "next/server";

import { previewInvitationByToken } from "@/modules/platform";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    enforceRateLimit(request, {
      bucket: "invitations:preview",
      limit: 20,
      windowMs: 60_000,
    });
    const token = new URL(request.url).searchParams.get("token")?.trim();
    if (!token) {
      throw new ValidationError("Invitation token is required");
    }
    const preview = await previewInvitationByToken(token);
    return NextResponse.json(
      { data: preview },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
