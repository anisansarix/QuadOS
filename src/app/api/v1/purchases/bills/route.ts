import { NextResponse } from "next/server";

import { paginationQuerySchema } from "@/lib/pagination";
import {
  createDraftPurchaseBill,
  createPurchaseBillSchema,
  listPurchaseBillsPaginated,
  listPurchasesQuerySchema,
} from "@/modules/purchases";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody, parseQuery } from "@/server/http/api";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

const paginatedBillsQuerySchema = listPurchasesQuerySchema.merge(paginationQuerySchema);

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
    const query = parseQuery(request, paginatedBillsQuerySchema);
    const page = await listPurchaseBillsPaginated(ctx, query);
    return NextResponse.json({
      data: page.items,
      meta: { nextCursor: page.nextCursor, hasMore: page.hasMore, limit: page.limit },
      requestId,
    });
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
    const input = await parseJsonBody(request, createPurchaseBillSchema);
    const data = await createDraftPurchaseBill(ctx, input, requestId);
    return NextResponse.json({ data, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
