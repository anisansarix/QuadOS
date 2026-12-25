import { NextResponse } from "next/server";

import { paginationQuerySchema } from "@/lib/pagination";
import {
  createManualJournal,
  createManualJournalSchema,
  listJournalsPaginated,
  listJournalsQuerySchema,
} from "@/modules/accounting";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

const paginatedJournalsQuerySchema = listJournalsQuerySchema.merge(
  paginationQuerySchema.pick({ cursor: true, search: true }),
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
    const url = new URL(request.url);
    const query = paginatedJournalsQuerySchema.parse({
      companyId: url.searchParams.get("companyId"),
      sourceDocType: url.searchParams.get("sourceDocType") ?? undefined,
      fromDate: url.searchParams.get("fromDate") ?? undefined,
      toDate: url.searchParams.get("toDate") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
      cursor: url.searchParams.get("cursor") ?? undefined,
      search: url.searchParams.get("search") ?? undefined,
    });
    const page = await listJournalsPaginated(ctx, query);
    return NextResponse.json({
      data: page.items,
      meta: { nextCursor: page.nextCursor, hasMore: page.hasMore, limit: page.limit },
      requestId,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "post",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ValidationError("Idempotency-Key header is required");
    }
    const body = await parseJsonBody(request, createManualJournalSchema);
    const data = await createManualJournal(ctx, body, idempotencyKey, requestId);
    return NextResponse.json(
      { data: data.result, replayed: data.replayed, requestId },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
