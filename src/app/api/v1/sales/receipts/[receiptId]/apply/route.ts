import { NextResponse } from "next/server";

import { uuidSchema } from "@/modules/platform";
import { applyReceiptAdvanceSchema, applyReceiptAdvanceToInvoices } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ receiptId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "post",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { receiptId } = await context.params;
    const parsedId = uuidSchema.safeParse(receiptId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid receiptId UUID");
    }
    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required");
    }
    const body = await parseJsonBody(request, applyReceiptAdvanceSchema);
    const data = await applyReceiptAdvanceToInvoices(
      ctx,
      parsedId.data,
      body,
      idempotencyKey,
      requestId,
    );
    return NextResponse.json(
      { data: data.result, replayed: data.replayed, requestId },
      { status: 200 },
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
