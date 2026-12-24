import { NextResponse } from "next/server";

import { updateWarehouse, updateWarehouseSchema, uuidSchema } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ warehouseId: string }> },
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
    const { warehouseId } = await context.params;
    const parsedId = uuidSchema.safeParse(warehouseId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid warehouseId UUID");
    }
    const body = await parseJsonBody(request, updateWarehouseSchema);
    const data = await updateWarehouse(ctx, parsedId.data, body, requestId);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
