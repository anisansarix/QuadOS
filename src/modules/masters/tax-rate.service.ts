import { and, asc, eq, isNull, lte, gte, or } from "drizzle-orm";

import { toDecimal } from "@/lib/money";
import type {
  CreateTaxRateInput,
  ListTaxRatesQuery,
  UpdateTaxRateInput,
} from "@/modules/masters/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { companies, taxRates } from "@/server/db/schema";
import {
  ConflictError,
  getPgErrorCode,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";

export async function listTaxRates(ctx: TenantContext, query: ListTaxRatesQuery = {}) {
  authorize(ctx, "accounting:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(taxRates.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(taxRates.companyId, query.companyId));
    if (query.effectiveDate) {
      conditions.push(lte(taxRates.effectiveFrom, query.effectiveDate));
      conditions.push(
        or(isNull(taxRates.effectiveTo), gte(taxRates.effectiveTo, query.effectiveDate))!,
      );
    }

    return tx
      .select()
      .from(taxRates)
      .where(and(...conditions))
      .orderBy(asc(taxRates.ratePercent), asc(taxRates.code));
  });
}

export async function createTaxRate(
  ctx: TenantContext,
  input: CreateTaxRateInput,
  requestId?: string,
) {
  authorize(ctx, "accounting:write");
  if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
    throw new ValidationError("effectiveTo cannot be earlier than effectiveFrom");
  }

  if (input.taxType === "GST") {
    const rate = toDecimal(input.ratePercent);
    const cgst = toDecimal(input.cgstPercent);
    const sgst = toDecimal(input.sgstPercent);
    const igst = toDecimal(input.igstPercent);
    if (!cgst.plus(sgst).equals(igst) || !igst.equals(rate)) {
      throw new ValidationError(
        "For GST rates, cgstPercent + sgstPercent must equal igstPercent and ratePercent",
      );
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

      if (!company) throw new NotFoundError("Company not found");

      const [created] = await tx
        .insert(taxRates)
        .values({
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          code: input.code,
          name: input.name,
          taxType: input.taxType,
          ratePercent: input.ratePercent,
          cgstPercent: input.cgstPercent,
          sgstPercent: input.sgstPercent,
          igstPercent: input.igstPercent,
          cessPercent: input.cessPercent,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo ?? null,
          isDefault: input.isDefault,
          isActive: input.isActive,
        })
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "tax_rate.created",
        entityType: "tax_rate",
        entityId: created!.id,
        requestId,
        metadata: { code: created!.code, effectiveFrom: created!.effectiveFrom },
      });

      return created!;
    });
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("A tax rate with this code and effective date already exists");
    }
    throw err;
  }
}

export async function updateTaxRate(
  ctx: TenantContext,
  taxRateId: string,
  input: UpdateTaxRateInput,
  requestId?: string,
) {
  authorize(ctx, "accounting:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(taxRates)
      .where(and(eq(taxRates.organizationId, ctx.organizationId), eq(taxRates.id, taxRateId)))
      .limit(1);

    if (!existing) throw new NotFoundError("Tax rate not found");

    if (input.effectiveTo && input.effectiveTo < existing.effectiveFrom) {
      throw new ValidationError("effectiveTo cannot be earlier than effectiveFrom");
    }

    const [updated] = await tx
      .update(taxRates)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.effectiveTo !== undefined ? { effectiveTo: input.effectiveTo } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(taxRates.organizationId, ctx.organizationId), eq(taxRates.id, taxRateId)))
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "tax_rate.updated",
      entityType: "tax_rate",
      entityId: taxRateId,
      requestId,
      metadata: { changedFields: Object.keys(input) },
    });

    return updated!;
  });
}
