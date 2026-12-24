import { NextResponse } from "next/server";

import { updateMember, updateMemberSchema, uuidSchema } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ membershipId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "mutation",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { membershipId } = await context.params;
    const parsedId = uuidSchema.safeParse(membershipId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid membershipId UUID");
    }

    const body = await parseJsonBody(request, updateMemberSchema);
    const data = await updateMember(
      ctx,
      parsedId.data,
      { roleId: body.roleId, status: body.status },
      requestId,
    );
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
