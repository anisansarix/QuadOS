import { z } from "zod";

import { indianStateCodeSchema } from "@/lib/india";

const positiveDecimalSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,4})?$/, "Must be a positive decimal with up to 4 decimal places")
  .refine((v) => Number(v) > 0, "Must be greater than zero");

const nonNegativeDecimalSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,4})?$/, "Must be a non-negative decimal with up to 4 decimal places");

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const purchaseLineInputSchema = z.object({
  itemId: z.string().uuid().nullable().optional(),
  itemType: z.enum(["GOODS", "SERVICE"]).default("GOODS"),
  warehouseId: z.string().uuid().nullable().optional(),
  description: z.string().trim().min(1).max(300).optional(),
  hsnSacCode: z.string().trim().toUpperCase().min(2).max(12).optional(),
  unitOfMeasure: z.string().trim().toUpperCase().min(1).max(16).optional(),
  quantity: positiveDecimalSchema,
  unitPrice: nonNegativeDecimalSchema,
  discountAmount: nonNegativeDecimalSchema.default("0.0000"),
  taxRateId: z.string().uuid().nullable().optional(),
  itcEligibility: z.enum(["ELIGIBLE", "INELIGIBLE"]).optional(),
});

export const createPurchaseOrderSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  warehouseId: z.string().uuid().nullable().optional(),
  vendorId: z.string().uuid(),
  orderDate: isoDateSchema,
  expectedDeliveryDate: isoDateSchema.nullable().optional(),
  placeOfSupplyStateCode: indianStateCodeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  terms: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(purchaseLineInputSchema).min(1),
});

export const updatePurchaseOrderSchema = z.object({
  warehouseId: z.string().uuid().nullable().optional(),
  expectedDeliveryDate: isoDateSchema.nullable().optional(),
  status: z.enum(["DRAFT", "CONFIRMED", "CANCELLED"]).optional(),
  placeOfSupplyStateCode: indianStateCodeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  terms: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(purchaseLineInputSchema).min(1).optional(),
});

export const convertPurchaseOrderSchema = z.object({
  billDate: isoDateSchema.optional(),
  dueDate: isoDateSchema.optional(),
  vendorBillNumber: z.string().trim().min(1).max(100).nullable().optional(),
  vendorBillDate: isoDateSchema.nullable().optional(),
  warehouseId: z.string().uuid().nullable().optional(),
});

export const createPurchaseBillSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  warehouseId: z.string().uuid().nullable().optional(),
  vendorId: z.string().uuid(),
  vendorBillNumber: z.string().trim().min(1).max(100).nullable().optional(),
  vendorBillDate: isoDateSchema.nullable().optional(),
  billDate: isoDateSchema,
  dueDate: isoDateSchema.optional(),
  placeOfSupplyStateCode: indianStateCodeSchema.optional(),
  tdsSection: z.string().trim().max(32).nullable().optional(),
  tdsAmount: nonNegativeDecimalSchema.default("0.0000"),
  notes: z.string().trim().max(1000).nullable().optional(),
  terms: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(purchaseLineInputSchema).min(1),
});

export const updatePurchaseBillSchema = z
  .object({
    warehouseId: z.string().uuid().nullable().optional(),
    vendorBillNumber: z.string().trim().min(1).max(100).nullable().optional(),
    vendorBillDate: isoDateSchema.nullable().optional(),
    billDate: isoDateSchema.optional(),
    dueDate: isoDateSchema.optional(),
    placeOfSupplyStateCode: indianStateCodeSchema.optional(),
    tdsSection: z.string().trim().max(32).nullable().optional(),
    tdsAmount: nonNegativeDecimalSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    terms: z.string().trim().max(1000).nullable().optional(),
    lines: z.array(purchaseLineInputSchema).min(1).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "At least one field must be provided");

export const debitNoteLineInputSchema = z.object({
  purchaseBillLineId: z.string().uuid(),
  quantity: positiveDecimalSchema,
  unitPrice: nonNegativeDecimalSchema.optional(),
  discountAmount: nonNegativeDecimalSchema.optional(),
  description: z.string().trim().min(1).max(300).optional(),
});

export const createDebitNoteSchema = z.object({
  purchaseBillId: z.string().uuid(),
  debitNoteDate: isoDateSchema,
  reason: z.string().trim().min(2).max(500),
  returnStockItems: z.boolean().default(false),
  warehouseId: z.string().uuid().nullable().optional(),
  lines: z.array(debitNoteLineInputSchema).min(1),
});

export const applyDebitNoteSchema = z.object({
  targetPurchaseBillId: z.string().uuid(),
  applicationDate: isoDateSchema,
  amount: positiveDecimalSchema,
  notes: z.string().trim().max(500).nullable().optional(),
});

export const refundDebitNoteSchema = z.object({
  branchId: z.string().uuid().optional(),
  refundAccountId: z.string().uuid().optional(),
  paymentMode: z.enum(["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "CARD", "OTHER"]),
  refundDate: isoDateSchema,
  amount: positiveDecimalSchema,
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const recordPaymentMadeSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  vendorId: z.string().uuid(),
  paymentDate: isoDateSchema,
  paymentMode: z.enum(["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "CARD", "OTHER"]),
  depositAccountId: z.string().uuid().optional(),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  netAmount: nonNegativeDecimalSchema,
  tdsAmount: nonNegativeDecimalSchema.default("0.0000"),
  tdsSection: z.string().trim().max(32).nullable().optional(),
  overrideTdsGuard: z.boolean().default(false),
  notes: z.string().trim().max(1000).nullable().optional(),
  allocations: z
    .array(
      z.object({
        purchaseBillId: z.string().uuid(),
        amount: positiveDecimalSchema,
      }),
    )
    .default([]),
});

export const voidPurchaseDocumentSchema = z.object({
  voidDate: isoDateSchema,
  reason: z.string().trim().min(3, "Please provide a reason (min 3 characters)").max(400),
});

export const applyPaymentAdvanceSchema = z.object({
  applicationDate: isoDateSchema,
  overrideTdsGuard: z.boolean().default(false),
  allocations: z
    .array(
      z.object({
        purchaseBillId: z.string().uuid(),
        amount: positiveDecimalSchema,
      }),
    )
    .min(1, "Select at least one purchase bill to apply the advance"),
});

export const listPurchasesQuerySchema = z.object({
  companyId: z.string().uuid().optional(),
  status: z.string().trim().optional(),
  vendorId: z.string().uuid().optional(),
});

export type PurchaseLineInput = z.infer<typeof purchaseLineInputSchema>;
export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;
export type UpdatePurchaseOrderInput = z.infer<typeof updatePurchaseOrderSchema>;
export type ConvertPurchaseOrderInput = z.infer<typeof convertPurchaseOrderSchema>;
export type CreatePurchaseBillInput = z.infer<typeof createPurchaseBillSchema>;
export type UpdatePurchaseBillInput = z.infer<typeof updatePurchaseBillSchema>;
export type DebitNoteLineInput = z.infer<typeof debitNoteLineInputSchema>;
export type CreateDebitNoteInput = z.infer<typeof createDebitNoteSchema>;
export type ApplyDebitNoteInput = z.infer<typeof applyDebitNoteSchema>;
export type RefundDebitNoteInput = z.infer<typeof refundDebitNoteSchema>;
export type RecordPaymentMadeInput = z.infer<typeof recordPaymentMadeSchema>;
export type VoidPurchaseDocumentInput = z.infer<typeof voidPurchaseDocumentSchema>;
export type ApplyPaymentAdvanceInput = z.infer<typeof applyPaymentAdvanceSchema>;
export type ListPurchasesQuery = z.infer<typeof listPurchasesQuerySchema>;
