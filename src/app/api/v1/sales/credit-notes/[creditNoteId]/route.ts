import { NextResponse } from "next/server";
import { z } from "zod";

import { getCreditNoteById } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ creditNoteId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { creditNoteId } = await context.params;
    const parsed = uuidSchema.safeParse(creditNoteId);
    if (!parsed.success) throw new ValidationError("Invalid creditNoteId UUID");
    const data = await getCreditNoteById(ctx, parsed.data);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
