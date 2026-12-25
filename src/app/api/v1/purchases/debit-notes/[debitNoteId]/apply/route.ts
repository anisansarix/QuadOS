import { NextResponse } from "next/server";
import { z } from "zod";

import { applyDebitNoteSchema, applyDebitNoteToBill } from "@/modules/purchases";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ debitNoteId: string }> },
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
    const { debitNoteId } = await context.params;
    const parsedId = uuidSchema.safeParse(debitNoteId);
    if (!parsedId.success) throw new ValidationError("Invalid debitNoteId UUID");

    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required to apply a debit note");
    }

    const input = await parseJsonBody(request, applyDebitNoteSchema);
    const data = await applyDebitNoteToBill(ctx, parsedId.data, input, idempotencyKey, requestId);
    return NextResponse.json(
      { data: data.result, replayed: data.replayed, requestId },
      { status: 200 },
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
