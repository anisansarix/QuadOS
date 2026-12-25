import { and, eq } from "drizzle-orm";

import { evaluatePostingDate } from "@/lib/period-lock";
import { formatIstDate } from "@/lib/time";
import { companies } from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

/**
 * Enforces company-level fiscal period lock (`books_locked_through`) and
 * future-posting-date window (`max_future_posting_days`) inside `withTenantTx`.
 */
export async function assertPostingDateAllowed(
  tx: TenantTransaction,
  params: {
    organizationId: string;
    companyId: string;
    documentDate: string;
    asOfIstDate?: string;
  },
): Promise<void> {
  const [company] = await tx
    .select({
      booksLockedThrough: companies.booksLockedThrough,
      maxFuturePostingDays: companies.maxFuturePostingDays,
    })
    .from(companies)
    .where(
      and(eq(companies.organizationId, params.organizationId), eq(companies.id, params.companyId)),
    )
    .limit(1);

  if (!company) {
    throw new NotFoundError("Company not found");
  }

  const todayIst = params.asOfIstDate ?? formatIstDate(new Date());
  const check = evaluatePostingDate({
    documentDate: params.documentDate,
    booksLockedThrough: company.booksLockedThrough,
    maxFuturePostingDays: company.maxFuturePostingDays,
    todayIst,
  });

  if (!check.allowed) {
    if (check.code === "PERIOD_LOCKED") {
      throw new ConflictError(check.message);
    }
    throw new ValidationError(check.message);
  }
}
