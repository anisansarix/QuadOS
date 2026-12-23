import { NextResponse } from "next/server";

import { auditLogQuerySchema, listAuditLogs } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseQuery } from "@/server/http/api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const query = parseQuery(request, auditLogQuerySchema);
    const data = await listAuditLogs(ctx, query);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
