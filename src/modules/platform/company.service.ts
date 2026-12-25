import { and, asc, eq } from "drizzle-orm";

import {
  companyPdfSettingsSchema,
  mergeCompanyPdfSettings,
  type CompanyPdfSettings,
} from "@/lib/pdf-settings";
import type {
  CreateCompanyInput,
  UpdateCompanyInput,
  UpdateCompanyPeriodLockInput,
} from "@/modules/platform/schemas";
import { recordAuditLog } from "@/server/audit";
import { seedCompanyDefaults } from "@/server/finance/seed";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { companies } from "@/server/db/schema";
import { ForbiddenError, NotFoundError } from "@/server/http/errors";

export async function listCompanies(ctx: TenantContext) {
  authorize(ctx, "company:read");
  return withTenantTx(ctx.organizationId, async (tx) =>
    tx
      .select()
      .from(companies)
      .where(eq(companies.organizationId, ctx.organizationId))
      .orderBy(asc(companies.name)),
  );
}

export async function getCompanyById(ctx: TenantContext, companyId: string) {
  authorize(ctx, "company:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [company] = await tx
      .select()
      .from(companies)
      .where(and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, companyId)))
      .limit(1);

    if (!company) {
      throw new NotFoundError("Company not found");
    }
    return company;
  });
}

export async function createCompany(
  ctx: TenantContext,
  input: CreateCompanyInput,
  requestId?: string,
) {
  authorize(ctx, "company:create");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [created] = await tx
      .insert(companies)
      .values({
        organizationId: ctx.organizationId,
        name: input.name,
        legalName: input.legalName,
        pan: input.pan ?? null,
        financialYearStartMonth: input.financialYearStartMonth,
        roundingMode: input.roundingMode,
        moduleFlags: input.moduleFlags,
      })
      .returning();

    await seedCompanyDefaults(tx, {
      organizationId: ctx.organizationId,
      companyId: created!.id,
    });

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "company.created",
      entityType: "company",
      entityId: created!.id,
      requestId,
      metadata: {
        name: created!.name,
        roundingMode: created!.roundingMode,
        moduleFlags: created!.moduleFlags,
      },
    });

    return created!;
  });
}

export async function updateCompanyPeriodLock(
  ctx: TenantContext,
  companyId: string,
  input: UpdateCompanyPeriodLockInput,
  requestId?: string,
) {
  authorize(ctx, "accounting:post");
  if (ctx.role.slug !== "owner" && ctx.role.slug !== "admin") {
    throw new ForbiddenError("Only an organization owner or admin can update period locks");
  }

  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(companies)
      .where(and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, companyId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Company not found");
    }

    const nextMaxFuture = input.maxFuturePostingDays ?? existing.maxFuturePostingDays;
    const [updated] = await tx
      .update(companies)
      .set({
        booksLockedThrough: input.booksLockedThrough,
        maxFuturePostingDays: nextMaxFuture,
        updatedAt: new Date(),
      })
      .where(and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, companyId)))
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "company.period_lock_updated",
      entityType: "company",
      entityId: companyId,
      requestId,
      metadata: {
        previousLockedThrough: existing.booksLockedThrough,
        nextLockedThrough: input.booksLockedThrough,
        maxFuturePostingDays: nextMaxFuture,
        reason: input.reason,
      },
    });

    return updated!;
  });
}

export async function updateCompanySettings(
  ctx: TenantContext,
  companyId: string,
  input: UpdateCompanyInput,
  requestId?: string,
) {
  authorize(ctx, "company:update");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(companies)
      .where(and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, companyId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Company not found");
    }

    const [updated] = await tx
      .update(companies)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.legalName !== undefined ? { legalName: input.legalName } : {}),
        ...(input.pan !== undefined ? { pan: input.pan } : {}),
        ...(input.financialYearStartMonth !== undefined
          ? { financialYearStartMonth: input.financialYearStartMonth }
          : {}),
        ...(input.roundingMode !== undefined ? { roundingMode: input.roundingMode } : {}),
        ...(input.moduleFlags !== undefined ? { moduleFlags: input.moduleFlags } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, companyId)))
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "company.updated",
      entityType: "company",
      entityId: companyId,
      requestId,
      metadata: {
        changedFields: Object.keys(input),
      },
    });

    return updated!;
  });
}

export async function getCompanyPdfSettings(
  ctx: TenantContext,
  companyId: string,
): Promise<CompanyPdfSettings> {
  authorize(ctx, "company:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [company] = await tx
      .select({ pdfSettings: companies.pdfSettings })
      .from(companies)
      .where(and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, companyId)))
      .limit(1);

    if (!company) {
      throw new NotFoundError("Company not found");
    }
    return mergeCompanyPdfSettings(company.pdfSettings);
  });
}

export async function updateCompanyPdfSettings(
  ctx: TenantContext,
  companyId: string,
  input: unknown,
  requestId?: string,
): Promise<CompanyPdfSettings> {
  authorize(ctx, "company:update");
  const parsed = companyPdfSettingsSchema.parse(input);

  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select({ id: companies.id })
      .from(companies)
      .where(and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, companyId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Company not found");
    }

    await tx
      .update(companies)
      .set({
        pdfSettings: parsed,
        updatedAt: new Date(),
      })
      .where(and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, companyId)));

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "company.pdf_settings_updated",
      entityType: "company",
      entityId: companyId,
      requestId,
      metadata: {
        accentColor: parsed.accentColor,
        showUpiQr: parsed.showUpiQr,
        hasLogo: Boolean(parsed.logoDataUrl),
      },
    });

    return parsed;
  });
}
