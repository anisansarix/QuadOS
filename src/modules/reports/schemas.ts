import { z } from "zod";

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const dateRangeReportQuerySchema = z.object({
  companyId: z.string().uuid(),
  fromDate: isoDateSchema,
  toDate: isoDateSchema,
});

export const glLedgerQuerySchema = dateRangeReportQuerySchema.extend({
  glAccountId: z.string().uuid(),
});

export const partyLedgerQuerySchema = dateRangeReportQuerySchema.extend({
  partyId: z.string().uuid(),
});

export const partyAgingQuerySchema = z.object({
  companyId: z.string().uuid(),
  direction: z.enum(["AR", "AP"]),
  asOfDate: isoDateSchema,
});

export const stockSummaryQuerySchema = z.object({
  companyId: z.string().uuid(),
  warehouseId: z.string().uuid().optional(),
  search: z.string().trim().max(120).optional(),
});

export const stockLedgerQuerySchema = z.object({
  companyId: z.string().uuid(),
  itemId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const balanceSheetQuerySchema = z.object({
  companyId: z.string().uuid(),
  asOfDate: isoDateSchema,
});

export type DateRangeReportQuery = z.infer<typeof dateRangeReportQuerySchema>;
export type BalanceSheetQuery = z.infer<typeof balanceSheetQuerySchema>;
export type GlLedgerQuery = z.infer<typeof glLedgerQuerySchema>;
export type PartyLedgerQuery = z.infer<typeof partyLedgerQuerySchema>;
export type PartyAgingQuery = z.infer<typeof partyAgingQuerySchema>;
export type StockSummaryQuery = z.infer<typeof stockSummaryQuerySchema>;
export type StockLedgerQuery = z.infer<typeof stockLedgerQuerySchema>;
