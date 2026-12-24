import { NextResponse } from "next/server";
import { z } from "zod";

import {
  listInvoiceDispatches,
  queueInvoiceEmailDispatch,
  queueInvoiceEmailSchema,
} from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

const invoiceIdSchema = z.string().uuid();

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ invoiceId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { invoiceId } = await context.params;
    const parsedId = invoiceIdSchema.safeParse(invoiceId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid invoice ID");
    }

    const rows = await listInvoiceDispatches(ctx, parsedId.data);
    return NextResponse.json({ data: rows, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(request: Request, context: { params: Promise<{ invoiceId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "dispatch",
      limit: 20,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { invoiceId } = await context.params;
    const parsedId = invoiceIdSchema.safeParse(invoiceId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid invoice ID");
    }

    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required");
    }

    const body = await parseJsonBody(request, queueInvoiceEmailSchema);
    const { replayed, result } = await queueInvoiceEmailDispatch(
      ctx,
      parsedId.data,
      body,
      idempotencyKey,
      requestId,
    );

    return NextResponse.json(
      { data: result, replayed, requestId },
      { status: replayed ? 200 : 202 },
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
