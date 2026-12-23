import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";

import { normalizeGstin, validateGstin } from "@/lib/india";
import type { OnboardOrganizationInput } from "@/modules/platform/schemas";
import { recordAuditLog } from "@/server/audit";
import { seedCompanyDefaults } from "@/server/finance/seed";
import { SYSTEM_ROLES } from "@/server/auth/permissions";
import type { ServerSessionUser } from "@/server/auth/context";
import { withTenantTx } from "@/server/db";
import {
  authSessions,
  branches,
  companies,
  organizationMemberships,
  organizations,
  roles,
  warehouses,
} from "@/server/db/schema";
import { ConflictError, getPgErrorCode, ValidationError } from "@/server/http/errors";

export interface OnboardingResult {
  organizationId: string;
  companyId: string;
  branchId: string;
  warehouseId: string | null;
  membershipId: string;
}

export async function onboardOrganization(
  user: ServerSessionUser,
  sessionId: string,
  input: OnboardOrganizationInput,
  requestId?: string,
): Promise<OnboardingResult> {
  const organizationId = crypto.randomUUID();
  const normalizedGstin = input.branch.gstin ? normalizeGstin(input.branch.gstin) : null;

  if (normalizedGstin) {
    const gstinCheck = validateGstin(normalizedGstin, input.branch.stateCode);
    if (!gstinCheck.valid) {
      throw new ValidationError(gstinCheck.reason);
    }
  }

  try {
    return await withTenantTx(
      organizationId,
      async (tx) => {
        await tx.insert(organizations).values({
          id: organizationId,
          name: input.organizationName,
          slug: input.slug,
        });

        const insertedRoles = await tx
          .insert(roles)
          .values(
            SYSTEM_ROLES.map((r) => ({
              organizationId,
              slug: r.slug,
              name: r.name,
              isSystem: true,
              permissions: [...r.permissions],
            })),
          )
          .returning({ id: roles.id, slug: roles.slug });

        const ownerRole = insertedRoles.find((r) => r.slug === "owner");
        if (!ownerRole) {
          throw new Error("Owner system role failed to seed");
        }

        const [membership] = await tx
          .insert(organizationMemberships)
          .values({
            organizationId,
            userId: user.id,
            roleId: ownerRole.id,
            status: "active",
          })
          .returning({ id: organizationMemberships.id });

        const [company] = await tx
          .insert(companies)
          .values({
            organizationId,
            name: input.company.name,
            legalName: input.company.legalName,
            pan: input.company.pan ?? null,
            financialYearStartMonth: input.company.financialYearStartMonth,
            roundingMode: input.company.roundingMode,
            moduleFlags: input.company.moduleFlags,
          })
          .returning({ id: companies.id });

        await seedCompanyDefaults(tx, {
          organizationId,
          companyId: company!.id,
        });

        const [branch] = await tx
          .insert(branches)
          .values({
            organizationId,
            companyId: company!.id,
            name: input.branch.name,
            code: input.branch.code,
            stateCode: input.branch.stateCode,
            gstin: normalizedGstin,
            addressLine1: input.branch.addressLine1 ?? null,
            addressLine2: input.branch.addressLine2 ?? null,
            city: input.branch.city ?? null,
            pincode: input.branch.pincode ?? null,
            isDefault: true,
            isActive: true,
          })
          .returning({ id: branches.id });

        let warehouseId: string | null = null;
        if (input.company.moduleFlags.inventory) {
          const [warehouse] = await tx
            .insert(warehouses)
            .values({
              organizationId,
              companyId: company!.id,
              branchId: branch!.id,
              name: input.warehouse?.name ?? "Main Warehouse",
              code: input.warehouse?.code ?? "MAIN",
              isDefault: true,
              isActive: true,
            })
            .returning({ id: warehouses.id });
          warehouseId = warehouse!.id;
        }

        await tx
          .update(authSessions)
          .set({ activeOrganizationId: organizationId, updatedAt: new Date() })
          .where(and(eq(authSessions.id, sessionId), eq(authSessions.userId, user.id)));

        await recordAuditLog(tx, {
          organizationId,
          actorUserId: user.id,
          action: "organization.created",
          entityType: "organization",
          entityId: organizationId,
          requestId,
          metadata: {
            slug: input.slug,
            companyId: company!.id,
            branchId: branch!.id,
            warehouseId,
            inventoryEnabled: input.company.moduleFlags.inventory,
          },
        });

        return {
          organizationId,
          companyId: company!.id,
          branchId: branch!.id,
          warehouseId,
          membershipId: membership!.id,
        };
      },
      { userId: user.id },
    );
  } catch (err) {
    if (getPgErrorCode(err) === "23505") {
      throw new ConflictError("An organization with this slug already exists");
    }
    throw err;
  }
}
