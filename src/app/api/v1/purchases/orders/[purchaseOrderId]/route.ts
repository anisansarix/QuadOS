import { NextResponse } from "next/server";
import { z } from "zod";

import {
  getPurchaseOrderById,
  updatePurchaseOrder,
  updatePurchaseOrderSchema,
} from "@/modules/purchases";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ purchaseOrderId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { purchaseOrderId } = await context.params;
    const parsed = uuidSchema.safeParse(purchaseOrderId);
    if (!parsed.success) throw new ValidationError("Invalid purchaseOrderId UUID");
    const data = await getPurchaseOrderById(ctx, parsed.data);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ purchaseOrderId: string }> },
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
    const { purchaseOrderId } = await context.params;
    const parsed = uuidSchema.safeParse(purchaseOrderId);
    if (!parsed.success) throw new ValidationError("Invalid purchaseOrderId UUID");
    const input = await parseJsonBody(request, updatePurchaseOrderSchema);
    const data = await updatePurchaseOrder(ctx, parsed.data, input, requestId);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
