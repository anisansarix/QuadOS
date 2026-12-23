import { NextResponse } from "next/server";

import {
  createTaxRate,
  createTaxRateSchema,
  listTaxRates,
  listTaxRatesQuerySchema,
} from "@/modules/masters";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody, parseQuery } from "@/server/http/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const query = parseQuery(request, listTaxRatesQuerySchema);
    const data = await listTaxRates(ctx, query);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const body = await parseJsonBody(request, createTaxRateSchema);
    const data = await createTaxRate(ctx, body, requestId);
    return NextResponse.json({ data, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
