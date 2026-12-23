import { NextResponse } from "next/server";

import {
  updateMemberRole,
  updateMemberSchema,
  updateMemberStatus,
  uuidSchema,
} from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ membershipId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { membershipId } = await context.params;
    const parsedId = uuidSchema.safeParse(membershipId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid membershipId UUID");
    }

    const body = await parseJsonBody(request, updateMemberSchema);
    let data: unknown;
    if (body.roleId !== undefined) {
      data = await updateMemberRole(ctx, parsedId.data, body.roleId, requestId);
    }
    if (body.status !== undefined) {
      data = await updateMemberStatus(ctx, parsedId.data, body.status, requestId);
    }
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
