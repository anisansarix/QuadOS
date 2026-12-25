import { NextResponse } from "next/server";

import { paginationQuerySchema } from "@/lib/pagination";
import {
  createParty,
  createPartySchema,
  listPartiesPaginated,
  listPartiesQuerySchema,
} from "@/modules/masters";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody, parseQuery } from "@/server/http/api";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

const paginatedPartiesQuerySchema = listPartiesQuerySchema.merge(
  paginationQuerySchema.pick({
    limit: true,
    cursor: true,
  }),
);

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
    const query = parseQuery(request, paginatedPartiesQuerySchema);
    const page = await listPartiesPaginated(ctx, query);
    return NextResponse.json(
      {
        data: page.items,
        meta: { nextCursor: page.nextCursor, hasMore: page.hasMore, limit: page.limit },
        requestId,
      },
      { status: 200 },
    );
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
    const body = await parseJsonBody(request, createPartySchema);
    const data = await createParty(ctx, body, requestId);
    return NextResponse.json({ data, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
