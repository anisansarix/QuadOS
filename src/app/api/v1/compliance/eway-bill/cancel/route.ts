import { NextResponse } from "next/server";

import { cancelEwayBillRecord, cancelEwayBillSchema } from "@/modules/compliance";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const input = await parseJsonBody(request, cancelEwayBillSchema);
    const data = await cancelEwayBillRecord(ctx, input, requestId);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
