import { NextResponse } from "next/server";
import { z } from "zod";

import { postCreditNote } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ creditNoteId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { creditNoteId } = await context.params;
    const parsed = uuidSchema.safeParse(creditNoteId);
    if (!parsed.success) throw new ValidationError("Invalid creditNoteId UUID");

    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required to post a credit note");
    }

    const data = await postCreditNote(ctx, parsed.data, idempotencyKey, requestId);
    return NextResponse.json(
      { data: data.result, replayed: data.replayed, requestId },
      { status: 200 },
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
