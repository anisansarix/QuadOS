import { NextResponse } from "next/server";

import {
  createPurchaseOrder,
  createPurchaseOrderSchema,
  listPurchaseOrders,
  listPurchasesQuerySchema,
} from "@/modules/purchases";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "read",
      limit: 120,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const url = new URL(request.url);
    const parsed = listPurchasesQuerySchema.safeParse({
      companyId: url.searchParams.get("companyId") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      vendorId: url.searchParams.get("vendorId") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError("Invalid query parameters", parsed.error.flatten());
    }
    const data = await listPurchaseOrders(ctx, parsed.data);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "mutation",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const input = await parseJsonBody(request, createPurchaseOrderSchema);
    const data = await createPurchaseOrder(ctx, input, requestId);
    return NextResponse.json({ data, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
