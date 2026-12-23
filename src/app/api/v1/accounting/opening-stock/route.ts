import { NextResponse } from "next/server";

import { postOpeningStock, postOpeningStockSchema } from "@/modules/accounting";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required to post opening stock");
    }
    const input = await parseJsonBody(request, postOpeningStockSchema);
    const data = await postOpeningStock(ctx, input, idempotencyKey, requestId);
    return NextResponse.json(
      { data: data.result, replayed: data.replayed, requestId },
      { status: 201 },
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
