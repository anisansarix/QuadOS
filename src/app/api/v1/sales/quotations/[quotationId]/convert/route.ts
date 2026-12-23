import { NextResponse } from "next/server";
import { z } from "zod";

import { convertQuotation, convertQuotationSchema } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ quotationId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { quotationId } = await context.params;
    const parsed = uuidSchema.safeParse(quotationId);
    if (!parsed.success) throw new ValidationError("Invalid quotationId UUID");
    const body = await parseJsonBody(request, convertQuotationSchema);
    const data = await convertQuotation(ctx, parsed.data, body, requestId);
    return NextResponse.json({ data, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
