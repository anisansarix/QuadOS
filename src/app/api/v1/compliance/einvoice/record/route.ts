import { NextResponse } from "next/server";

import { recordEinvoiceAcknowledgement, recordEinvoiceSchema } from "@/modules/compliance";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "compliance",
      limit: 30,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required to record an IRN");
    }
    const input = await parseJsonBody(request, recordEinvoiceSchema);
    const data = await recordEinvoiceAcknowledgement(ctx, input, idempotencyKey, requestId);
    return NextResponse.json(
      { data: data.result, replayed: data.replayed, requestId },
      { status: 200 },
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
