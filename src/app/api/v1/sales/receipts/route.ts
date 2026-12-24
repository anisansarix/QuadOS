import { NextResponse } from "next/server";

import {
  listReceipts,
  listSalesQuerySchema,
  recordPaymentReceipt,
  recordReceiptSchema,
} from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody, parseQuery } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const query = parseQuery(request, listSalesQuerySchema);
    const data = await listReceipts(ctx, query);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "post",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required to record a payment receipt");
    }
    const body = await parseJsonBody(request, recordReceiptSchema);
    const data = await recordPaymentReceipt(ctx, body, idempotencyKey, requestId);
    return NextResponse.json(
      { data: data.result, replayed: data.replayed, requestId },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
