import { NextResponse } from "next/server";
import { z } from "zod";

import { getReceiptById } from "@/modules/sales";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";
const uuidSchema = z.string().uuid();

export async function GET(request: Request, context: { params: Promise<{ receiptId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "read",
      limit: 120,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { receiptId } = await context.params;
    const parsed = uuidSchema.safeParse(receiptId);
    if (!parsed.success) throw new ValidationError("Invalid receiptId UUID");
    const data = await getReceiptById(ctx, parsed.data);
    return NextResponse.json({ data, requestId }, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
