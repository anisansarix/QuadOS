import { z } from "zod";

import {
  indianPincodeSchema,
  indianStateCodeSchema,
  normalizeGstin,
  panSchema,
  validateGstin,
} from "@/lib/india";

export const uuidSchema = z.string().uuid();

export const moduleFlagsSchema = z.object({
  inventory: z.boolean().default(true),
  services: z.boolean().default(true),
});

export const roundingModeSchema = z.enum(["nearest_rupee", "exact_paise"]);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase alphanumeric with hyphens");

export const branchCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9]{2,4}$/,
    "Branch code must be 2–4 uppercase alphanumeric characters (e.g., HO, SRT, MUM1)",
  );

export const onboardOrganizationSchema = z
  .object({
    organizationName: z.string().trim().min(2).max(120),
    slug: slugSchema,
    company: z.object({
      name: z.string().trim().min(2).max(120),
      legalName: z.string().trim().min(2).max(160),
      pan: panSchema.nullable().optional(),
      financialYearStartMonth: z.number().int().min(1).max(12).default(4),
      roundingMode: roundingModeSchema.default("nearest_rupee"),
      moduleFlags: moduleFlagsSchema.default({ inventory: true, services: true }),
    }),
    branch: z.object({
      name: z.string().trim().min(2).max(120).default("Head Office"),
      code: branchCodeSchema.default("HO"),
      stateCode: indianStateCodeSchema,
      gstin: z.string().trim().nullable().optional(),
      addressLine1: z.string().trim().max(200).nullable().optional(),
      addressLine2: z.string().trim().max(200).nullable().optional(),
      city: z.string().trim().max(100).nullable().optional(),
      pincode: indianPincodeSchema.nullable().optional(),
    }),
    warehouse: z
      .object({
        name: z.string().trim().min(2).max(120).default("Main Warehouse"),
        code: z.string().trim().toUpperCase().min(1).max(20).default("MAIN"),
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.branch.gstin) {
      const check = validateGstin(data.branch.gstin, data.branch.stateCode);
      if (!check.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["branch", "gstin"],
          message: check.reason,
        });
      } else {
        data.branch.gstin = normalizeGstin(data.branch.gstin);
      }
    }
  });

export const switchOrganizationSchema = z.object({
  organizationId: uuidSchema,
});

export const createCompanySchema = z.object({
  name: z.string().trim().min(2).max(120),
  legalName: z.string().trim().min(2).max(160),
  pan: panSchema.nullable().optional(),
  financialYearStartMonth: z.number().int().min(1).max(12).default(4),
  roundingMode: roundingModeSchema.default("nearest_rupee"),
  moduleFlags: moduleFlagsSchema.default({ inventory: true, services: true }),
});

export const updateCompanySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    legalName: z.string().trim().min(2).max(160).optional(),
    pan: panSchema.nullable().optional(),
    financialYearStartMonth: z.number().int().min(1).max(12).optional(),
    roundingMode: roundingModeSchema.optional(),
    moduleFlags: z
      .object({
        inventory: z.boolean(),
        services: z.boolean(),
      })
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const createBranchSchema = z
  .object({
    companyId: uuidSchema,
    name: z.string().trim().min(2).max(120),
    code: branchCodeSchema,
    stateCode: indianStateCodeSchema,
    gstin: z.string().trim().nullable().optional(),
    addressLine1: z.string().trim().max(200).nullable().optional(),
    addressLine2: z.string().trim().max(200).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    pincode: indianPincodeSchema.nullable().optional(),
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.gstin) {
      const check = validateGstin(data.gstin, data.stateCode);
      if (!check.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: check.reason,
        });
      }
    }
  });

export const updateBranchSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    code: branchCodeSchema.optional(),
    stateCode: indianStateCodeSchema.optional(),
    gstin: z.string().trim().nullable().optional(),
    addressLine1: z.string().trim().max(200).nullable().optional(),
    addressLine2: z.string().trim().max(200).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    pincode: indianPincodeSchema.nullable().optional(),
    isDefault: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const createWarehouseSchema = z.object({
  companyId: uuidSchema,
  branchId: uuidSchema.nullable().optional(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().toUpperCase().min(1).max(20),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const updateWarehouseSchema = z
  .object({
    branchId: uuidSchema.nullable().optional(),
    name: z.string().trim().min(2).max(120).optional(),
    code: branchCodeSchema.optional(),
    isDefault: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const memberStatusSchema = z.enum(["active", "invited", "suspended"]);

export const updateMemberSchema = z
  .object({
    roleId: uuidSchema.optional(),
    status: memberStatusSchema.optional(),
  })
  .refine((data) => data.roleId !== undefined || data.status !== undefined, {
    message: "Provide roleId and/or status to update",
  });

export const listByCompanyQuerySchema = z.object({
  companyId: uuidSchema.optional(),
});

export const auditLogQuerySchema = z.object({
  entityType: z.string().trim().min(1).max(64).optional(),
  action: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().email("Please enter a valid email address").max(254),
  roleId: uuidSchema,
  expiresInDays: z.coerce.number().int().min(1).max(30).default(7),
});

export const acceptInvitationExistingSchema = z.object({
  token: z.string().trim().min(20).max(200),
});

export const acceptInvitationRegisterSchema = z.object({
  token: z.string().trim().min(20).max(200),
  name: z.string().trim().min(2, "Full name is required").max(120),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export const updateCompanyPeriodLockSchema = z.object({
  booksLockedThrough: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .nullable(),
  maxFuturePostingDays: z.coerce.number().int().min(0).max(365).optional(),
  reason: z.string().trim().min(3, "Please provide a reason (min 3 characters)").max(300),
});

export type UpdateCompanyPeriodLockInput = z.infer<typeof updateCompanyPeriodLockSchema>;
export type OnboardOrganizationInput = z.infer<typeof onboardOrganizationSchema>;
export type CreateCompanyInput = z.infer<typeof createCompanySchema>;
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
export type CreateWarehouseInput = z.infer<typeof createWarehouseSchema>;
export type UpdateWarehouseInput = z.infer<typeof updateWarehouseSchema>;
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
