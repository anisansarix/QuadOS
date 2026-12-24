import { complianceDocumentLookupSchema, exportNicEinvoiceJson } from "@/modules/compliance";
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
      bucket: "export",
      limit: 30,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const url = new URL(request.url);
    const parsed = complianceDocumentLookupSchema.safeParse({
      documentType: url.searchParams.get("documentType"),
      documentId: url.searchParams.get("documentId"),
    });
    if (!parsed.success) {
      throw new ValidationError("Invalid query parameters", parsed.error.flatten());
    }
    const { payload, filename } = await exportNicEinvoiceJson(ctx, parsed.data);
    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
