import { z } from "zod";

import { downloadArchivedDispatchPdf } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

const dispatchIdSchema = z.string().uuid();

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ dispatchId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "pdf",
      limit: 60,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { dispatchId } = await context.params;
    const parsedId = dispatchIdSchema.safeParse(dispatchId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid dispatch ID");
    }

    const { buffer, filename } = await downloadArchivedDispatchPdf(ctx, parsedId.data);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
