import { NextResponse } from "next/server";
import { z } from "zod";

import { applyCreditNoteSchema, applyCreditNoteToInvoice } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ creditNoteId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "post",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { creditNoteId } = await context.params;
    const parsedId = uuidSchema.safeParse(creditNoteId);
    if (!parsedId.success) throw new ValidationError("Invalid creditNoteId UUID");

    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required to apply a credit note");
    }

    const input = await parseJsonBody(request, applyCreditNoteSchema);
    const data = await applyCreditNoteToInvoice(
      ctx,
      parsedId.data,
      input,
      idempotencyKey,
      requestId,
    );
    return NextResponse.json(
      { data: data.result, replayed: data.replayed, requestId },
      { status: 200 },
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
