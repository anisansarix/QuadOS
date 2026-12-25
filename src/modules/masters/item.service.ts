import { and, asc, eq, gt, ilike, or } from "drizzle-orm";

import { buildPaginatedResult, decodeCursor, type PaginatedResult } from "@/lib/pagination";

import type { CreateItemInput, ListItemsQuery, UpdateItemInput } from "@/modules/masters/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { companies, items, taxRates } from "@/server/db/schema";
import {
  ConflictError,
  getPgErrorCode,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";

export async function listItems(ctx: TenantContext, query: ListItemsQuery = {}) {
  authorize(ctx, "item:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(items.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(items.companyId, query.companyId));
    if (query.itemType) conditions.push(eq(items.itemType, query.itemType));
    if (query.isActive !== undefined) conditions.push(eq(items.isActive, query.isActive));
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(
          ilike(items.name, pattern),
          ilike(items.sku, pattern),
          ilike(items.hsnSacCode, pattern),
        )!,
      );
    }

    return tx
      .select()
      .from(items)
      .where(and(...conditions))
      .orderBy(asc(items.name), asc(items.id));
  });
}

export async function listItemsPaginated(
  ctx: TenantContext,
  query: ListItemsQuery & { limit?: number; cursor?: string } = {},
): Promise<PaginatedResult<typeof items.$inferSelect>> {
  authorize(ctx, "item:read");
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(items.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(items.companyId, query.companyId));
    if (query.itemType) conditions.push(eq(items.itemType, query.itemType));
    if (query.isActive !== undefined) conditions.push(eq(items.isActive, query.isActive));
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(
          ilike(items.name, pattern),
          ilike(items.sku, pattern),
          ilike(items.hsnSacCode, pattern),
        )!,
      );
    }
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c.name || !c.id) throw new ValidationError("INVALID_CURSOR: Missing name/id");
      conditions.push(or(gt(items.name, c.name), and(eq(items.name, c.name), gt(items.id, c.id)))!);
    }

    const rows = await tx
      .select()
      .from(items)
      .where(and(...conditions))
      .orderBy(asc(items.name), asc(items.id))
      .limit(limit + 1);

    return buildPaginatedResult(rows, limit, (last) => ({ name: last.name, id: last.id }));
  });
}

export async function getItemById(ctx: TenantContext, itemId: string) {
  authorize(ctx, "item:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [item] = await tx
      .select()
      .from(items)
      .where(and(eq(items.organizationId, ctx.organizationId), eq(items.id, itemId)))
      .limit(1);

    if (!item) throw new NotFoundError("Item not found");
    return item;
  });
}

export async function createItem(ctx: TenantContext, input: CreateItemInput, requestId?: string) {
  authorize(ctx, "item:write");
  if (input.itemType === "SERVICE" && input.trackInventory) {
    throw new ValidationError("SERVICE items cannot enable inventory tracking");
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

      if (input.defaultTaxRateId) {
        const [taxRate] = await tx
          .select({ id: taxRates.id })
          .from(taxRates)
          .where(
            and(
              eq(taxRates.organizationId, ctx.organizationId),
              eq(taxRates.companyId, input.companyId),
              eq(taxRates.id, input.defaultTaxRateId),
            ),
          )
          .limit(1);
        if (!taxRate) throw new NotFoundError("Default tax rate not found in the company");
      }

      const [created] = await tx
        .insert(items)
        .values({
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          itemType: input.itemType,
          sku: input.sku,
          name: input.name,
          description: input.description ?? null,
          hsnSacCode: input.hsnSacCode,
          unitOfMeasure: input.unitOfMeasure,
          trackInventory: input.itemType === "GOODS" ? input.trackInventory : false,
          defaultTaxRateId: input.defaultTaxRateId ?? null,
          salePrice: input.salePrice,
          purchasePrice: input.purchasePrice,
          defaultTdsSection: input.defaultTdsSection ?? null,
          defaultTdsRate: input.defaultTdsRate ?? null,
          isActive: input.isActive,
        })
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "item.created",
        entityType: "item",
        entityId: created!.id,
        requestId,
        metadata: {
          sku: created!.sku,
          itemType: created!.itemType,
          hsnSacCode: created!.hsnSacCode,
        },
      });

      return created!;
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("An item with this SKU already exists for the company");
    }
    throw err;
  }
}

export async function updateItem(
  ctx: TenantContext,
  itemId: string,
  input: UpdateItemInput,
  requestId?: string,
) {
  authorize(ctx, "item:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(items)
      .where(and(eq(items.organizationId, ctx.organizationId), eq(items.id, itemId)))
      .limit(1);

    if (!existing) throw new NotFoundError("Item not found");

    if (existing.itemType === "SERVICE" && input.trackInventory === true) {
      throw new ValidationError("SERVICE items cannot enable inventory tracking");
    }

    if (input.defaultTaxRateId) {
      const [taxRate] = await tx
        .select({ id: taxRates.id })
        .from(taxRates)
        .where(
          and(
            eq(taxRates.organizationId, ctx.organizationId),
            eq(taxRates.companyId, existing.companyId),
            eq(taxRates.id, input.defaultTaxRateId),
          ),
        )
        .limit(1);
      if (!taxRate) throw new NotFoundError("Default tax rate not found in the company");
    }

    const [updated] = await tx
      .update(items)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.hsnSacCode !== undefined ? { hsnSacCode: input.hsnSacCode } : {}),
        ...(input.unitOfMeasure !== undefined ? { unitOfMeasure: input.unitOfMeasure } : {}),
        ...(input.trackInventory !== undefined ? { trackInventory: input.trackInventory } : {}),
        ...(input.defaultTaxRateId !== undefined
          ? { defaultTaxRateId: input.defaultTaxRateId }
          : {}),
        ...(input.salePrice !== undefined ? { salePrice: input.salePrice } : {}),
        ...(input.purchasePrice !== undefined ? { purchasePrice: input.purchasePrice } : {}),
        ...(input.defaultTdsSection !== undefined
          ? { defaultTdsSection: input.defaultTdsSection }
          : {}),
        ...(input.defaultTdsRate !== undefined ? { defaultTdsRate: input.defaultTdsRate } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(items.organizationId, ctx.organizationId), eq(items.id, itemId)))
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "item.updated",
      entityType: "item",
      entityId: itemId,
      requestId,
      metadata: { changedFields: Object.keys(input) },
    });

    return updated!;
  });
}
