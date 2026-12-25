import { and, asc, eq } from "drizzle-orm";

import { normalizeGstin, validateGstin } from "@/lib/india";
import type { CreateBranchInput, UpdateBranchInput } from "@/modules/platform/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { branches, companies, documentSequences } from "@/server/db/schema";
import {
  ConflictError,
  getPgErrorCode,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";

export async function listBranches(ctx: TenantContext, companyId?: string) {
  authorize(ctx, "branch:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(branches.organizationId, ctx.organizationId)];
    if (companyId) {
      conditions.push(eq(branches.companyId, companyId));
    }
    return tx
      .select()
      .from(branches)
      .where(and(...conditions))
      .orderBy(asc(branches.name));
  });
}

export async function createBranch(
  ctx: TenantContext,
  input: CreateBranchInput,
  requestId?: string,
) {
  authorize(ctx, "branch:create");
  const normalizedGstin = input.gstin ? normalizeGstin(input.gstin) : null;
  if (normalizedGstin) {
    const check = validateGstin(normalizedGstin, input.stateCode);
    if (!check.valid) {
      throw new ValidationError(check.reason);
    }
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

      if (!company) {
        throw new NotFoundError("Company not found");
      }

      if (input.isDefault) {
        await tx
          .update(branches)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(branches.organizationId, ctx.organizationId),
              eq(branches.companyId, input.companyId),
              eq(branches.isDefault, true),
            ),
          );
      }

      const [created] = await tx
        .insert(branches)
        .values({
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          name: input.name,
          code: input.code,
          stateCode: input.stateCode,
          gstin: normalizedGstin,
          addressLine1: input.addressLine1 ?? null,
          addressLine2: input.addressLine2 ?? null,
          city: input.city ?? null,
          pincode: input.pincode ?? null,
          isDefault: input.isDefault,
          isActive: input.isActive,
        })
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "branch.created",
        entityType: "branch",
        entityId: created!.id,
        requestId,
        metadata: {
          companyId: input.companyId,
          code: created!.code,
          stateCode: created!.stateCode,
          isDefault: created!.isDefault,
        },
      });

      return created!;
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("A branch with this code already exists for the company");
    }
    throw err;
  }
}

export async function updateBranch(
  ctx: TenantContext,
  branchId: string,
  input: UpdateBranchInput,
  requestId?: string,
) {
  authorize(ctx, "branch:update");
  try {
    return await withTenantTx(ctx.organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(branches)
        .where(and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, branchId)))
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Branch not found");
      }

      if (input.code !== undefined && input.code !== existing.code) {
        const [existingSeq] = await tx
          .select({ id: documentSequences.id })
          .from(documentSequences)
          .where(
            and(
              eq(documentSequences.organizationId, ctx.organizationId),
              eq(documentSequences.companyId, existing.companyId),
              eq(documentSequences.branchId, existing.id),
            ),
          )
          .limit(1);

        if (existingSeq) {
          throw new ConflictError(
            "Cannot change branch code after statutory documents have been issued for this branch",
          );
        }
      }

      const nextStateCode = input.stateCode ?? existing.stateCode;
      const nextGstin =
        input.gstin !== undefined
          ? input.gstin
            ? normalizeGstin(input.gstin)
            : null
          : existing.gstin;

      if (nextGstin) {
        const check = validateGstin(nextGstin, nextStateCode);
        if (!check.valid) {
          throw new ValidationError(check.reason);
        }
      }

      const nextIsDefault = input.isDefault ?? existing.isDefault;
      const nextIsActive = input.isActive ?? existing.isActive;

      if (existing.isDefault && !nextIsActive && nextIsDefault) {
        throw new ConflictError(
          "Cannot deactivate the default branch without assigning another default branch first",
        );
      }

      if (existing.isDefault && input.isDefault === false) {
        throw new ConflictError(
          "Cannot unset default branch directly; mark another branch as default instead",
        );
      }

      if (input.isDefault === true && !existing.isDefault) {
        await tx
          .update(branches)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(branches.organizationId, ctx.organizationId),
              eq(branches.companyId, existing.companyId),
              eq(branches.isDefault, true),
            ),
          );
      }

      const [updated] = await tx
        .update(branches)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.code !== undefined ? { code: input.code } : {}),
          stateCode: nextStateCode,
          gstin: nextGstin,
          ...(input.addressLine1 !== undefined ? { addressLine1: input.addressLine1 } : {}),
          ...(input.addressLine2 !== undefined ? { addressLine2: input.addressLine2 } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.pincode !== undefined ? { pincode: input.pincode } : {}),
          isDefault: nextIsDefault,
          isActive: nextIsActive,
          updatedAt: new Date(),
        })
        .where(and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, branchId)))
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "branch.updated",
        entityType: "branch",
        entityId: branchId,
        requestId,
        metadata: { changedFields: Object.keys(input) },
      });

      return updated!;
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("A branch with this code already exists for the company");
    }
    throw err;
  }
}
