import { NextResponse } from "next/server";
import { z } from "zod";

import {
  getPurchaseBillById,
  updateDraftPurchaseBill,
  updatePurchaseBillSchema,
} from "@/modules/purchases";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function GET(request: Request, context: { params: Promise<{ billId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { billId } = await context.params;
    const parsed = uuidSchema.safeParse(billId);
    if (!parsed.success) throw new ValidationError("Invalid billId UUID");
    const data = await getPurchaseBillById(ctx, parsed.data);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ billId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "mutation",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { billId } = await context.params;
    const parsed = uuidSchema.safeParse(billId);
    if (!parsed.success) throw new ValidationError("Invalid billId UUID");
    const input = await parseJsonBody(request, updatePurchaseBillSchema);
    const data = await updateDraftPurchaseBill(ctx, parsed.data, input, requestId);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
