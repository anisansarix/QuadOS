import { NextResponse } from "next/server";

import { getPartyLedger, partyLedgerQuerySchema } from "@/modules/reports";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const url = new URL(request.url);
    const parsed = partyLedgerQuerySchema.safeParse({
      companyId: url.searchParams.get("companyId"),
      partyId: url.searchParams.get("partyId"),
      fromDate: url.searchParams.get("fromDate"),
      toDate: url.searchParams.get("toDate"),
    });
    if (!parsed.success) {
      throw new ValidationError("Invalid query parameters", parsed.error.flatten());
    }
    const data = await getPartyLedger(ctx, parsed.data);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
