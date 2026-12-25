import { and, asc, eq, gt, ilike, or } from "drizzle-orm";

import { normalizeGstin, validateGstin } from "@/lib/india";
import { buildPaginatedResult, decodeCursor, type PaginatedResult } from "@/lib/pagination";
import type {
  CreatePartyInput,
  ListPartiesQuery,
  UpdatePartyInput,
} from "@/modules/masters/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { companies, parties } from "@/server/db/schema";
import {
  ConflictError,
  getPgErrorCode,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";

export async function listParties(ctx: TenantContext, query: ListPartiesQuery = {}) {
  authorize(ctx, "party:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(parties.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(parties.companyId, query.companyId));
    if (query.partyType) conditions.push(eq(parties.partyType, query.partyType));
    if (query.isActive !== undefined) conditions.push(eq(parties.isActive, query.isActive));
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(
          ilike(parties.name, pattern),
          ilike(parties.code, pattern),
          ilike(parties.gstin, pattern),
        )!,
      );
    }

    return tx
      .select()
      .from(parties)
      .where(and(...conditions))
      .orderBy(asc(parties.name), asc(parties.id));
  });
}

export async function listPartiesPaginated(
  ctx: TenantContext,
  query: ListPartiesQuery & { limit?: number; cursor?: string } = {},
): Promise<PaginatedResult<typeof parties.$inferSelect>> {
  authorize(ctx, "party:read");
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(parties.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(parties.companyId, query.companyId));
    if (query.partyType) conditions.push(eq(parties.partyType, query.partyType));
    if (query.isActive !== undefined) conditions.push(eq(parties.isActive, query.isActive));
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(
          ilike(parties.name, pattern),
          ilike(parties.code, pattern),
          ilike(parties.gstin, pattern),
        )!,
      );
    }
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c.name || !c.id) throw new ValidationError("INVALID_CURSOR: Missing name/id");
      conditions.push(
        or(gt(parties.name, c.name), and(eq(parties.name, c.name), gt(parties.id, c.id)))!,
      );
    }

    const rows = await tx
      .select()
      .from(parties)
      .where(and(...conditions))
      .orderBy(asc(parties.name), asc(parties.id))
      .limit(limit + 1);

    return buildPaginatedResult(rows, limit, (last) => ({ name: last.name, id: last.id }));
  });
}

export async function getPartyById(ctx: TenantContext, partyId: string) {
  authorize(ctx, "party:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [party] = await tx
      .select()
      .from(parties)
      .where(and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, partyId)))
      .limit(1);

    if (!party) throw new NotFoundError("Party not found");
    return party;
  });
}

export async function createParty(ctx: TenantContext, input: CreatePartyInput, requestId?: string) {
  authorize(ctx, "party:write");
  const normalizedGstin = input.gstin ? normalizeGstin(input.gstin) : null;
  if (normalizedGstin) {
    const check = validateGstin(normalizedGstin, input.stateCode);
    if (!check.valid) throw new ValidationError(check.reason);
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
        .insert(parties)
        .values({
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          partyType: input.partyType,
          code: input.code,
          name: input.name,
          legalName: input.legalName ?? null,
          gstin: normalizedGstin,
          pan: input.pan ?? null,
          stateCode: input.stateCode,
          email: input.email ?? null,
          phone: input.phone ?? null,
          billingAddress: input.billingAddress ?? null,
          shippingAddress: input.shippingAddress ?? null,
          creditLimit: input.creditLimit ?? null,
          paymentTermsDays: input.paymentTermsDays,
          defaultTdsSection: input.defaultTdsSection ?? null,
          defaultTdsRate: input.defaultTdsRate ?? null,
          isActive: input.isActive,
        })
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "party.created",
        entityType: "party",
        entityId: created!.id,
        requestId,
        metadata: {
          code: created!.code,
          partyType: created!.partyType,
          stateCode: created!.stateCode,
        },
      });

      return created!;
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("A party with this code already exists for the company");
    }
    throw err;
  }
}

export async function updateParty(
  ctx: TenantContext,
  partyId: string,
  input: UpdatePartyInput,
  requestId?: string,
) {
  authorize(ctx, "party:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(parties)
      .where(and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, partyId)))
      .limit(1);

    if (!existing) throw new NotFoundError("Party not found");

    const nextStateCode = input.stateCode ?? existing.stateCode;
    const nextGstin =
      input.gstin !== undefined
        ? input.gstin
          ? normalizeGstin(input.gstin)
          : null
        : existing.gstin;

    if (nextGstin) {
      const check = validateGstin(nextGstin, nextStateCode);
      if (!check.valid) throw new ValidationError(check.reason);
    }

    const [updated] = await tx
      .update(parties)
      .set({
        ...(input.partyType !== undefined ? { partyType: input.partyType } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.legalName !== undefined ? { legalName: input.legalName } : {}),
        gstin: nextGstin,
        ...(input.pan !== undefined ? { pan: input.pan } : {}),
        stateCode: nextStateCode,
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.billingAddress !== undefined ? { billingAddress: input.billingAddress } : {}),
        ...(input.shippingAddress !== undefined ? { shippingAddress: input.shippingAddress } : {}),
        ...(input.creditLimit !== undefined ? { creditLimit: input.creditLimit } : {}),
        ...(input.paymentTermsDays !== undefined
          ? { paymentTermsDays: input.paymentTermsDays }
          : {}),
        ...(input.defaultTdsSection !== undefined
          ? { defaultTdsSection: input.defaultTdsSection }
          : {}),
        ...(input.defaultTdsRate !== undefined ? { defaultTdsRate: input.defaultTdsRate } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, partyId)))
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "party.updated",
      entityType: "party",
      entityId: partyId,
      requestId,
      metadata: { changedFields: Object.keys(input) },
    });

    return updated!;
  });
}
