import { and, asc, eq } from "drizzle-orm";

import type {
  CreateGlAccountInput,
  ListGlAccountsQuery,
  UpdateGlAccountInput,
} from "@/modules/masters/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { companies, glAccounts } from "@/server/db/schema";
import {
  ConflictError,
  getPgErrorCode,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";

export async function listGlAccounts(ctx: TenantContext, query: ListGlAccountsQuery = {}) {
  authorize(ctx, "accounting:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(glAccounts.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(glAccounts.companyId, query.companyId));
    if (query.accountType) conditions.push(eq(glAccounts.accountType, query.accountType));

    return tx
      .select()
      .from(glAccounts)
      .where(and(...conditions))
      .orderBy(asc(glAccounts.code));
  });
}

export async function createGlAccount(
  ctx: TenantContext,
  input: CreateGlAccountInput,
  requestId?: string,
) {
  authorize(ctx, "accounting:write");
  if (input.isPaymentAccount && input.accountType !== "ASSET") {
    throw new ValidationError("Only ASSET accounts can be marked as Cash/Bank payment accounts");
  }
  try {
    return await withTenantTx(ctx.organizationId, async (tx) => {
      const [company] = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(
          and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, input.companyId)),
        )
        .limit(1);

      if (!company) throw new NotFoundError("Company not found");

      const [created] = await tx
        .insert(glAccounts)
        .values({
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          code: input.code,
          name: input.name,
          accountType: input.accountType,
          isPaymentAccount: input.isPaymentAccount ?? false,
          isSystem: false,
          isActive: input.isActive,
        })
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "gl_account.created",
        entityType: "gl_account",
        entityId: created!.id,
        requestId,
        metadata: { code: created!.code, accountType: created!.accountType },
      });

      return created!;
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("A GL account with this code already exists for the company");
    }
    throw err;
  }
}

export async function updateGlAccount(
  ctx: TenantContext,
  accountId: string,
  input: UpdateGlAccountInput,
  requestId?: string,
) {
  authorize(ctx, "accounting:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(glAccounts)
      .where(and(eq(glAccounts.organizationId, ctx.organizationId), eq(glAccounts.id, accountId)))
      .limit(1);

    if (!existing) throw new NotFoundError("GL account not found");

    if (existing.isSystem) {
      if (input.accountType !== undefined && input.accountType !== existing.accountType) {
        throw new ConflictError("Cannot change account type of a system GL account");
      }
      if (input.isActive === false) {
        throw new ConflictError("Cannot deactivate a system GL account");
      }
      if (
        input.isPaymentAccount === false &&
        (existing.systemRole === "CASH" || existing.systemRole === "BANK")
      ) {
        throw new ConflictError("Cannot unmark system CASH or BANK accounts as payment accounts");
      }
    }

    const nextAccountType = input.accountType ?? existing.accountType;
    const nextIsPaymentAccount = input.isPaymentAccount ?? existing.isPaymentAccount;
    if (nextIsPaymentAccount && nextAccountType !== "ASSET") {
      throw new ValidationError("Only ASSET accounts can be marked as Cash/Bank payment accounts");
    }

    const [updated] = await tx
      .update(glAccounts)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.accountType !== undefined ? { accountType: input.accountType } : {}),
        ...(input.isPaymentAccount !== undefined
          ? { isPaymentAccount: input.isPaymentAccount }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(glAccounts.organizationId, ctx.organizationId), eq(glAccounts.id, accountId)))
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "gl_account.updated",
      entityType: "gl_account",
      entityId: accountId,
      requestId,
      metadata: { changedFields: Object.keys(input) },
    });

    return updated!;
  });
}
