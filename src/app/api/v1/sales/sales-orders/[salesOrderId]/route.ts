import { NextResponse } from "next/server";
import { z } from "zod";

import { getSalesOrderById, updateSalesOrder, updateSalesOrderSchema } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ salesOrderId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { salesOrderId } = await context.params;
    const parsed = uuidSchema.safeParse(salesOrderId);
    if (!parsed.success) throw new ValidationError("Invalid salesOrderId UUID");
    const data = await getSalesOrderById(ctx, parsed.data);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ salesOrderId: string }> },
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
    const { salesOrderId } = await context.params;
    const parsed = uuidSchema.safeParse(salesOrderId);
    if (!parsed.success) throw new ValidationError("Invalid salesOrderId UUID");
    const body = await parseJsonBody(request, updateSalesOrderSchema);
    const data = await updateSalesOrder(ctx, parsed.data, body, requestId);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
