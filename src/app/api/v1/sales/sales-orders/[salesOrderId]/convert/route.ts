import { NextResponse } from "next/server";
import { z } from "zod";

import { convertSalesOrderSchema, convertSalesOrderToInvoice } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ salesOrderId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "convert",
      limit: 30,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { salesOrderId } = await context.params;
    const parsed = uuidSchema.safeParse(salesOrderId);
    if (!parsed.success) throw new ValidationError("Invalid salesOrderId UUID");
    const body = await parseJsonBody(request, convertSalesOrderSchema);
    const data = await convertSalesOrderToInvoice(ctx, parsed.data, body, requestId);
    return NextResponse.json({ data, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
