import { NextResponse } from "next/server";

import { getPartyAgingReport, partyAgingQuerySchema } from "@/modules/reports";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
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
    const parsed = partyAgingQuerySchema.safeParse({
      companyId: url.searchParams.get("companyId"),
      direction: url.searchParams.get("direction"),
      asOfDate: url.searchParams.get("asOfDate"),
    });
    if (!parsed.success) {
      throw new ValidationError("Invalid query parameters", parsed.error.flatten());
    }
    const data = await getPartyAgingReport(ctx, parsed.data);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
