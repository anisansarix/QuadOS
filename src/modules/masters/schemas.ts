import { z } from "zod";

import { indianStateCodeSchema, panSchema } from "@/lib/india";

const decimalStringSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,4})?$/, "Must be a non-negative decimal with up to 4 decimal places");

const percentStringSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,3})?$/, "Must be a non-negative percentage with up to 3 decimal places");

const tdsRateSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}(?:\.\d{1,2})?$/, "TDS rate must be between 0 and 100")
  .refine((v) => Number(v) >= 0 && Number(v) <= 100, "TDS rate must be between 0 and 100");

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const partyTypeSchema = z.enum(["CUSTOMER", "VENDOR", "BOTH"]);
export const itemTypeSchema = z.enum(["GOODS", "SERVICE"]);
export const taxTypeSchema = z.enum(["GST", "EXEMPT", "NIL_RATED", "NON_GST"]);
export const accountTypeSchema = z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]);

export const listPartiesQuerySchema = z.object({
  companyId: z.string().uuid().optional(),
  partyType: partyTypeSchema.optional(),
  search: z.string().trim().max(120).optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const createPartySchema = z.object({
  companyId: z.string().uuid(),
  partyType: partyTypeSchema,
  code: z.string().trim().toUpperCase().min(1).max(32),
  name: z.string().trim().min(2).max(160),
  legalName: z.string().trim().max(200).nullable().optional(),
  gstin: z.string().trim().nullable().optional(),
  pan: panSchema.nullable().optional(),
  stateCode: indianStateCodeSchema,
  email: z.string().trim().email().nullable().optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  billingAddress: z.record(z.string(), z.unknown()).nullable().optional(),
  shippingAddress: z.record(z.string(), z.unknown()).nullable().optional(),
  creditLimit: decimalStringSchema.nullable().optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(0),
  defaultTdsSection: z.string().trim().max(32).nullable().optional(),
  defaultTdsRate: tdsRateSchema.nullable().optional(),
  isActive: z.boolean().default(true),
});

export const updatePartySchema = z
  .object({
    partyType: partyTypeSchema.optional(),
    name: z.string().trim().min(2).max(160).optional(),
    legalName: z.string().trim().max(200).nullable().optional(),
    gstin: z.string().trim().nullable().optional(),
    pan: panSchema.nullable().optional(),
    stateCode: indianStateCodeSchema.optional(),
    email: z.string().trim().email().nullable().optional(),
    phone: z.string().trim().max(32).nullable().optional(),
    billingAddress: z.record(z.string(), z.unknown()).nullable().optional(),
    shippingAddress: z.record(z.string(), z.unknown()).nullable().optional(),
    creditLimit: decimalStringSchema.nullable().optional(),
    paymentTermsDays: z.number().int().min(0).max(365).optional(),
    defaultTdsSection: z.string().trim().max(32).nullable().optional(),
    defaultTdsRate: tdsRateSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "At least one field must be provided");

export const listItemsQuerySchema = z.object({
  companyId: z.string().uuid().optional(),
  itemType: itemTypeSchema.optional(),
  search: z.string().trim().max(120).optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const createItemSchema = z
  .object({
    companyId: z.string().uuid(),
    itemType: itemTypeSchema,
    sku: z.string().trim().toUpperCase().min(1).max(40),
    name: z.string().trim().min(2).max(160),
    description: z.string().trim().max(500).nullable().optional(),
    hsnSacCode: z.string().trim().toUpperCase().min(2).max(12),
    unitOfMeasure: z.string().trim().toUpperCase().min(1).max(16).default("NOS"),
    trackInventory: z.boolean().default(false),
    defaultTaxRateId: z.string().uuid().nullable().optional(),
    salePrice: decimalStringSchema.default("0.0000"),
    purchasePrice: decimalStringSchema.default("0.0000"),
    defaultTdsSection: z.string().trim().max(32).nullable().optional(),
    defaultTdsRate: tdsRateSchema.nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.itemType === "SERVICE" && data.trackInventory) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["trackInventory"],
        message: "SERVICE items cannot enable inventory tracking",
      });
    }
  });

export const updateItemSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    hsnSacCode: z.string().trim().toUpperCase().min(2).max(12).optional(),
    unitOfMeasure: z.string().trim().toUpperCase().min(1).max(16).optional(),
    trackInventory: z.boolean().optional(),
    defaultTaxRateId: z.string().uuid().nullable().optional(),
    salePrice: decimalStringSchema.optional(),
    purchasePrice: decimalStringSchema.optional(),
    defaultTdsSection: z.string().trim().max(32).nullable().optional(),
    defaultTdsRate: tdsRateSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "At least one field must be provided");

export const listTaxRatesQuerySchema = z.object({
  companyId: z.string().uuid().optional(),
  effectiveDate: isoDateSchema.optional(),
});

export const createTaxRateSchema = z.object({
  companyId: z.string().uuid(),
  code: z.string().trim().toUpperCase().min(1).max(32),
  name: z.string().trim().min(2).max(80),
  taxType: taxTypeSchema,
  ratePercent: percentStringSchema,
  cgstPercent: percentStringSchema,
  sgstPercent: percentStringSchema,
  igstPercent: percentStringSchema,
  cessPercent: percentStringSchema.default("0.000"),
  effectiveFrom: isoDateSchema,
  effectiveTo: isoDateSchema.nullable().optional(),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const updateTaxRateSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    effectiveTo: isoDateSchema.nullable().optional(),
    isDefault: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "At least one field must be provided");

export const listGlAccountsQuerySchema = z.object({
  companyId: z.string().uuid().optional(),
  accountType: accountTypeSchema.optional(),
});

export const createGlAccountSchema = z.object({
  companyId: z.string().uuid(),
  code: z.string().trim().toUpperCase().min(1).max(20),
  name: z.string().trim().min(2).max(120),
  accountType: accountTypeSchema,
  isPaymentAccount: z.boolean().optional(),
  isActive: z.boolean().default(true),
});

export const updateGlAccountSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    accountType: accountTypeSchema.optional(),
    isPaymentAccount: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "At least one field must be provided");

export type CreatePartyInput = z.infer<typeof createPartySchema>;
export type UpdatePartyInput = z.infer<typeof updatePartySchema>;
export type ListPartiesQuery = z.infer<typeof listPartiesQuerySchema>;
export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type ListItemsQuery = z.infer<typeof listItemsQuerySchema>;
export type CreateTaxRateInput = z.infer<typeof createTaxRateSchema>;
export type UpdateTaxRateInput = z.infer<typeof updateTaxRateSchema>;
export type ListTaxRatesQuery = z.infer<typeof listTaxRatesQuerySchema>;
export type CreateGlAccountInput = z.infer<typeof createGlAccountSchema>;
export type UpdateGlAccountInput = z.infer<typeof updateGlAccountSchema>;
export type ListGlAccountsQuery = z.infer<typeof listGlAccountsQuerySchema>;
