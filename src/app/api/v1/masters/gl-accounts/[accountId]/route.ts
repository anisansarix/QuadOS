import { NextResponse } from "next/server";
import { z } from "zod";

import { updateGlAccount, updateGlAccountSchema } from "@/modules/masters";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

const uuidSchema = z.string().uuid();

export async function PATCH(request: Request, context: { params: Promise<{ accountId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "mutation",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { accountId } = await context.params;
    const parsed = uuidSchema.safeParse(accountId);
    if (!parsed.success) throw new ValidationError("Invalid accountId UUID");
    const body = await parseJsonBody(request, updateGlAccountSchema);
    const data = await updateGlAccount(ctx, parsed.data, body, requestId);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
