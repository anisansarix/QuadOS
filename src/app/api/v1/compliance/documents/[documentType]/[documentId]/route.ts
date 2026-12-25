import { NextResponse } from "next/server";

import { complianceDocumentLookupSchema, getDocumentComplianceStatus } from "@/modules/compliance";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ documentType: string; documentId: string }> },
) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "read",
      limit: 120,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const params = await context.params;
    const parsed = complianceDocumentLookupSchema.safeParse({
      documentType: params.documentType,
      documentId: params.documentId,
    });
    if (!parsed.success) {
      throw new ValidationError("Invalid document lookup parameters", parsed.error.flatten());
    }
    const data = await getDocumentComplianceStatus(ctx, parsed.data);
    return NextResponse.json({ data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
