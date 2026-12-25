import { NextResponse } from "next/server";

import {
  updateCompanyPeriodLock,
  updateCompanyPeriodLockSchema,
  uuidSchema,
} from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request, context: { params: Promise<{ companyId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "mutation",
      limit: 30,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { companyId } = await context.params;
    const parsedId = uuidSchema.safeParse(companyId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid companyId UUID");
    }
    const body = updateCompanyPeriodLockSchema.parse(await request.json());
    const updated = await updateCompanyPeriodLock(ctx, parsedId.data, body, requestId);
    return NextResponse.json({ data: updated });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
