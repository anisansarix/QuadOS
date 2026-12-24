import { and, asc, eq } from "drizzle-orm";

import type { CreateWarehouseInput, UpdateWarehouseInput } from "@/modules/platform/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { branches, companies, warehouses } from "@/server/db/schema";
import { ConflictError, getPgErrorCode, NotFoundError } from "@/server/http/errors";

export async function listWarehouses(ctx: TenantContext, companyId?: string) {
  authorize(ctx, "warehouse:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(warehouses.organizationId, ctx.organizationId)];
    if (companyId) {
      conditions.push(eq(warehouses.companyId, companyId));
    }
    return tx
      .select()
      .from(warehouses)
      .where(and(...conditions))
      .orderBy(asc(warehouses.name));
  });
}

export async function createWarehouse(
  ctx: TenantContext,
  input: CreateWarehouseInput,
  requestId?: string,
) {
  authorize(ctx, "warehouse:create");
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

      if (input.branchId) {
        const [branch] = await tx
          .select({ id: branches.id })
          .from(branches)
          .where(
            and(
              eq(branches.organizationId, ctx.organizationId),
              eq(branches.companyId, input.companyId),
              eq(branches.id, input.branchId),
            ),
          )
          .limit(1);

        if (!branch) {
          throw new NotFoundError("Branch not found in the specified company");
        }
      }

      if (input.isDefault) {
        await tx
          .update(warehouses)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(warehouses.organizationId, ctx.organizationId),
              eq(warehouses.companyId, input.companyId),
              eq(warehouses.isDefault, true),
            ),
          );
      }

      const [created] = await tx
        .insert(warehouses)
        .values({
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          branchId: input.branchId ?? null,
          name: input.name,
          code: input.code,
          isDefault: input.isDefault,
          isActive: input.isActive,
        })
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "warehouse.created",
        entityType: "warehouse",
        entityId: created!.id,
        requestId,
        metadata: {
          companyId: input.companyId,
          branchId: created!.branchId,
          code: created!.code,
        },
      });

      return created!;
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("A warehouse with this code already exists for the company");
    }
    throw err;
  }
}

export async function updateWarehouse(
  ctx: TenantContext,
  warehouseId: string,
  input: UpdateWarehouseInput,
  requestId?: string,
) {
  authorize(ctx, "warehouse:update");
  try {
    return await withTenantTx(ctx.organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(warehouses)
        .where(
          and(eq(warehouses.organizationId, ctx.organizationId), eq(warehouses.id, warehouseId)),
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Warehouse not found");
      }

      if (input.branchId) {
        const [branch] = await tx
          .select({ id: branches.id })
          .from(branches)
          .where(
            and(
              eq(branches.organizationId, ctx.organizationId),
              eq(branches.companyId, existing.companyId),
              eq(branches.id, input.branchId),
            ),
          )
          .limit(1);

        if (!branch) {
          throw new NotFoundError("Branch not found in the warehouse's company");
        }
      }

      if (input.isDefault === true && !existing.isDefault) {
        await tx
          .update(warehouses)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(
            and(
              eq(warehouses.organizationId, ctx.organizationId),
              eq(warehouses.companyId, existing.companyId),
              eq(warehouses.isDefault, true),
            ),
          );
      }

      const [updated] = await tx
        .update(warehouses)
        .set({
          ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.code !== undefined ? { code: input.code } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(eq(warehouses.organizationId, ctx.organizationId), eq(warehouses.id, warehouseId)),
        )
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "warehouse.updated",
        entityType: "warehouse",
        entityId: warehouseId,
        requestId,
        metadata: { changedFields: Object.keys(input) },
      });

      return updated!;
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("A warehouse with this code already exists for the company");
    }
    throw err;
  }
}
