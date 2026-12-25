import { NextResponse } from "next/server";

import {
  createInvitationSchema,
  createOrganizationInvitation,
  listOrganizationInvitations,
} from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const invitations = await listOrganizationInvitations(ctx);
    return NextResponse.json({ data: invitations });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "invitations:create",
      limit: 20,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const body = createInvitationSchema.parse(await request.json());
    const result = await createOrganizationInvitation(ctx, body, requestId);
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
