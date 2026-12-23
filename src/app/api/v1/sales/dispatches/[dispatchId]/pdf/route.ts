import { z } from "zod";

import { downloadArchivedDispatchPdf } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";

const dispatchIdSchema = z.string().uuid();

export async function GET(request: Request, context: { params: Promise<{ dispatchId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext();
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
