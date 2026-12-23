import { NextResponse } from "next/server";
import { z } from "zod";

import { getDebitNoteById } from "@/modules/purchases";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function GET(request: Request, context: { params: Promise<{ debitNoteId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { debitNoteId } = await context.params;
    const parsed = uuidSchema.safeParse(debitNoteId);
    if (!parsed.success) throw new ValidationError("Invalid debitNoteId UUID");
    const data = await getDebitNoteById(ctx, parsed.data);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
