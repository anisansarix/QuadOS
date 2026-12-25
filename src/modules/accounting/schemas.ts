import { z } from "zod";

const nonNegativeDecimalSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,4})?$/, "Must be a non-negative decimal with up to 4 decimal places");

const positiveDecimalSchema = z
  .string()
  .trim()
  .regex(/^\d+(?:\.\d{1,4})?$/, "Must be a positive decimal with up to 4 decimal places")
  .refine((v) => Number(v) > 0, "Must be greater than zero");

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const openingBalanceLineSchema = z
  .object({
    glAccountId: z.string().uuid(),
    partyId: z.string().uuid().nullable().optional(),
    debit: nonNegativeDecimalSchema.default("0.0000"),
    credit: nonNegativeDecimalSchema.default("0.0000"),
    description: z.string().trim().max(300).nullable().optional(),
  })
  .refine(
    (l) => {
      const d = Number(l.debit);
      const c = Number(l.credit);
      return !(d > 0 && c > 0) && (d > 0 || c > 0);
    },
    { message: "Each line must specify either debit > 0 or credit > 0, never both" },
  );

export const postOpeningBalanceJournalSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  entryDate: isoDateSchema,
  narration: z.string().trim().max(500).nullable().optional(),
  autoBalanceWithEquity: z.boolean().default(true),
  lines: z.array(openingBalanceLineSchema).min(1),
});

export const openingStockLineSchema = z.object({
  warehouseId: z.string().uuid(),
  itemId: z.string().uuid(),
  quantity: positiveDecimalSchema,
  unitCost: nonNegativeDecimalSchema,
});

export const postOpeningStockSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  entryDate: isoDateSchema,
  narration: z.string().trim().max(500).nullable().optional(),
  lines: z.array(openingStockLineSchema).min(1),
});

export const listOpeningVouchersQuerySchema = z.object({
  companyId: z.string().uuid(),
});

export const createManualJournalSchema = z.object({
  companyId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  voucherType: z.enum(["MANUAL", "CONTRA"]).default("MANUAL"),
  entryDate: isoDateSchema,
  narration: z.string().trim().min(2, "Narration is required").max(500),
  lines: z.array(openingBalanceLineSchema).min(2, "At least 2 lines are required"),
});

export const reverseJournalSchema = z.object({
  reversalDate: isoDateSchema,
  reason: z.string().trim().min(3, "Please provide a reason (min 3 characters)").max(400),
});

export const listJournalsQuerySchema = z.object({
  companyId: z.string().uuid(),
  sourceDocType: z
    .enum([
      "SALES_INVOICE",
      "CREDIT_NOTE",
      "PAYMENT_RECEIPT",
      "PURCHASE_BILL",
      "DEBIT_NOTE",
      "PAYMENT_MADE",
      "OPENING_BALANCE",
      "MANUAL",
      "CONTRA",
      "REVERSAL",
    ])
    .optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export type PostOpeningBalanceJournalInput = z.infer<typeof postOpeningBalanceJournalSchema>;
export type PostOpeningStockInput = z.infer<typeof postOpeningStockSchema>;
export type CreateManualJournalInput = z.infer<typeof createManualJournalSchema>;
export type ReverseJournalInput = z.infer<typeof reverseJournalSchema>;
export type ListJournalsQuery = z.infer<typeof listJournalsQuerySchema>;
