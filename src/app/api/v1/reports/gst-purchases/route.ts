import { NextResponse } from "next/server";

import {
  dateRangeReportQuerySchema,
  formatGstPurchaseRegisterCsv,
  getGstPurchaseRegister,
} from "@/modules/reports";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const url = new URL(request.url);
    const parsed = dateRangeReportQuerySchema.safeParse({
      companyId: url.searchParams.get("companyId"),
      fromDate: url.searchParams.get("fromDate"),
      toDate: url.searchParams.get("toDate"),
    });
    if (!parsed.success) {
      throw new ValidationError("Invalid query parameters", parsed.error.flatten());
    }
    if (url.searchParams.get("format") === "csv") {
      enforceRateLimit(request, {
        bucket: "export",
        limit: 30,
        windowMs: 60_000,
        keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
      });
    }
    const report = await getGstPurchaseRegister(ctx, parsed.data);

    if (url.searchParams.get("format") === "csv") {
      const csv = formatGstPurchaseRegisterCsv(report);
      const filename = `gst-purchase-register-${parsed.data.fromDate}-to-${parsed.data.toDate}.csv`;
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return NextResponse.json({ data: report, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
