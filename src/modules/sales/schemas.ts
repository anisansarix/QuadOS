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

export const salesLineInputSchema = z.object({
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
});

export const createQuotationSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  customerId: z.string().uuid(),
  quotationDate: isoDateSchema,
  validUntil: isoDateSchema.nullable().optional(),
  placeOfSupplyStateCode: indianStateCodeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  terms: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(salesLineInputSchema).min(1),
});

export const updateQuotationSchema = z.object({
  validUntil: isoDateSchema.nullable().optional(),
  status: z.enum(["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"]).optional(),
  placeOfSupplyStateCode: indianStateCodeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  terms: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(salesLineInputSchema).min(1).optional(),
});

export const convertQuotationSchema = z.object({
  target: z.enum(["sales_order", "sales_invoice"]),
  documentDate: isoDateSchema.optional(),
  dueDate: isoDateSchema.optional(),
  warehouseId: z.string().uuid().nullable().optional(),
});

export const createSalesOrderSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  customerId: z.string().uuid(),
  orderDate: isoDateSchema,
  expectedDeliveryDate: isoDateSchema.nullable().optional(),
  placeOfSupplyStateCode: indianStateCodeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  terms: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(salesLineInputSchema).min(1),
});

export const updateSalesOrderSchema = z.object({
  expectedDeliveryDate: isoDateSchema.nullable().optional(),
  status: z.enum(["DRAFT", "CONFIRMED", "CANCELLED"]).optional(),
  placeOfSupplyStateCode: indianStateCodeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  terms: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(salesLineInputSchema).min(1).optional(),
});

export const convertSalesOrderSchema = z.object({
  invoiceDate: isoDateSchema.optional(),
  dueDate: isoDateSchema.optional(),
  warehouseId: z.string().uuid().nullable().optional(),
});

export const createSalesInvoiceSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  warehouseId: z.string().uuid().nullable().optional(),
  customerId: z.string().uuid(),
  invoiceDate: isoDateSchema,
  dueDate: isoDateSchema.optional(),
  placeOfSupplyStateCode: indianStateCodeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  terms: z.string().trim().max(1000).nullable().optional(),
  lines: z.array(salesLineInputSchema).min(1),
});

export const updateSalesInvoiceSchema = z
  .object({
    warehouseId: z.string().uuid().nullable().optional(),
    invoiceDate: isoDateSchema.optional(),
    dueDate: isoDateSchema.optional(),
    placeOfSupplyStateCode: indianStateCodeSchema.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    terms: z.string().trim().max(1000).nullable().optional(),
    lines: z.array(salesLineInputSchema).min(1).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, "At least one field must be provided");

export const creditNoteLineInputSchema = z.object({
  salesInvoiceLineId: z.string().uuid(),
  quantity: positiveDecimalSchema,
  unitPrice: nonNegativeDecimalSchema.optional(),
  discountAmount: nonNegativeDecimalSchema.optional(),
  description: z.string().trim().min(1).max(300).optional(),
});

export const createCreditNoteSchema = z.object({
  salesInvoiceId: z.string().uuid(),
  creditNoteDate: isoDateSchema,
  reason: z.string().trim().min(2).max(500),
  restockItems: z.boolean().default(false),
  warehouseId: z.string().uuid().nullable().optional(),
  lines: z.array(creditNoteLineInputSchema).min(1),
});

export const applyCreditNoteSchema = z.object({
  targetSalesInvoiceId: z.string().uuid(),
  applicationDate: isoDateSchema,
  amount: positiveDecimalSchema,
  notes: z.string().trim().max(500).nullable().optional(),
});

export const refundCreditNoteSchema = z.object({
  branchId: z.string().uuid().optional(),
  refundAccountId: z.string().uuid().optional(),
  paymentMode: z.enum(["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "CARD", "OTHER"]),
  refundDate: isoDateSchema,
  amount: positiveDecimalSchema,
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const recordReceiptSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid(),
  customerId: z.string().uuid(),
  paymentDate: isoDateSchema,
  paymentMode: z.enum(["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "CARD", "OTHER"]),
  depositAccountId: z.string().uuid().optional(),
  referenceNumber: z.string().trim().max(100).nullable().optional(),
  netAmount: nonNegativeDecimalSchema,
  tdsAmount: nonNegativeDecimalSchema.default("0.0000"),
  tdsSection: z.string().trim().max(32).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  allocations: z
    .array(
      z.object({
        salesInvoiceId: z.string().uuid(),
        amount: positiveDecimalSchema,
      }),
    )
    .default([]),
});

export const voidDocumentSchema = z.object({
  voidDate: isoDateSchema,
  reason: z.string().trim().min(3, "Please provide a reason (min 3 characters)").max(400),
});

export const applyReceiptAdvanceSchema = z.object({
  applicationDate: isoDateSchema,
  allocations: z
    .array(
      z.object({
        salesInvoiceId: z.string().uuid(),
        amount: positiveDecimalSchema,
      }),
    )
    .min(1, "Select at least one invoice to apply the advance"),
});

export const listSalesQuerySchema = z.object({
  companyId: z.string().uuid().optional(),
  status: z.string().trim().optional(),
  customerId: z.string().uuid().optional(),
});

export type SalesLineInput = z.infer<typeof salesLineInputSchema>;
export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;
export type UpdateQuotationInput = z.infer<typeof updateQuotationSchema>;
export type ConvertQuotationInput = z.infer<typeof convertQuotationSchema>;
export type CreateSalesOrderInput = z.infer<typeof createSalesOrderSchema>;
export type UpdateSalesOrderInput = z.infer<typeof updateSalesOrderSchema>;
export type ConvertSalesOrderInput = z.infer<typeof convertSalesOrderSchema>;
export type CreateSalesInvoiceInput = z.infer<typeof createSalesInvoiceSchema>;
export type UpdateSalesInvoiceInput = z.infer<typeof updateSalesInvoiceSchema>;
export type CreditNoteLineInput = z.infer<typeof creditNoteLineInputSchema>;
export type CreateCreditNoteInput = z.infer<typeof createCreditNoteSchema>;
export type ApplyCreditNoteInput = z.infer<typeof applyCreditNoteSchema>;
export type RefundCreditNoteInput = z.infer<typeof refundCreditNoteSchema>;
export type RecordReceiptInput = z.infer<typeof recordReceiptSchema>;
export type VoidSalesDocumentInput = z.infer<typeof voidDocumentSchema>;
export type ApplyReceiptAdvanceInput = z.infer<typeof applyReceiptAdvanceSchema>;
export type ListSalesQuery = z.infer<typeof listSalesQuerySchema>;
