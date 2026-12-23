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

export type PostOpeningBalanceJournalInput = z.infer<typeof postOpeningBalanceJournalSchema>;
export type PostOpeningStockInput = z.infer<typeof postOpeningStockSchema>;
