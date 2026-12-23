import { NextResponse } from "next/server";

import { createItem, createItemSchema, listItems, listItemsQuerySchema } from "@/modules/masters";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody, parseQuery } from "@/server/http/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const query = parseQuery(request, listItemsQuerySchema);
    const data = await listItems(ctx, query);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const body = await parseJsonBody(request, createItemSchema);
    const data = await createItem(ctx, body, requestId);
    return NextResponse.json({ data, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
