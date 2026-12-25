import { NextResponse } from "next/server";

import { getJournalById } from "@/modules/accounting";
import { uuidSchema } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";
import { getRequestId, handleApiError } from "@/server/http/api";
import { ValidationError } from "@/server/http/errors";
import { enforceRateLimit } from "@/server/http/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ journalId: string }> }) {
  const requestId = getRequestId(request);
  try {
    const ctx = await requireTenantContext({ headers: request.headers });
    enforceRateLimit(request, {
      bucket: "read",
      limit: 120,
      windowMs: 60_000,
      keySuffix: `${ctx.organizationId}:${ctx.user.id}`,
    });
    const { journalId } = await context.params;
    const parsedId = uuidSchema.safeParse(journalId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid journalId UUID");
    }
    const entry = await getJournalById(ctx, parsedId.data);
    return NextResponse.json({ data: entry });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
