import { NextResponse } from "next/server";

import {
  createDraftPurchaseBill,
  createPurchaseBillSchema,
  listPurchaseBills,
  listPurchasesQuerySchema,
} from "@/modules/purchases";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const url = new URL(request.url);
    const parsed = listPurchasesQuerySchema.safeParse({
      companyId: url.searchParams.get("companyId") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      vendorId: url.searchParams.get("vendorId") ?? undefined,
    });
    if (!parsed.success) {
      throw new ValidationError("Invalid query parameters", parsed.error.flatten());
    }
    const data = await listPurchaseBills(ctx, parsed.data);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const input = await parseJsonBody(request, createPurchaseBillSchema);
    const data = await createDraftPurchaseBill(ctx, input, requestId);
    return NextResponse.json({ data, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
