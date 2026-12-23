import { NextResponse } from "next/server";

import { companyPdfSettingsSchema } from "@/lib/pdf-settings";
import { getCompanyPdfSettings, updateCompanyPdfSettings, uuidSchema } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError, parseJsonBody } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

export const dynamic = "force-dynamic";

function parseCompanyId(raw: string): string {
  const parsed = uuidSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError("Invalid companyId UUID");
  }
  return parsed.data;
}

export async function GET(request: Request, context: { params: Promise<{ companyId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { companyId } = await context.params;
    const data = await getCompanyPdfSettings(ctx, parseCompanyId(companyId));
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ companyId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    const { companyId } = await context.params;
    const body = await parseJsonBody(request, companyPdfSettingsSchema);
    const data = await updateCompanyPdfSettings(ctx, parseCompanyId(companyId), body, requestId);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
