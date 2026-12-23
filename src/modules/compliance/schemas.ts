import { z } from "zod";

import { ewayBillNumberSchema, irnSchema, vehicleNumberSchema } from "@/lib/gst-compliance";

export const complianceDocumentTypeSchema = z.enum(["SALES_INVOICE", "CREDIT_NOTE"]);

export const complianceDocumentLookupSchema = z.object({
  documentType: complianceDocumentTypeSchema,
  documentId: z.string().uuid(),
});

export const recordEinvoiceSchema = z.object({
  documentType: complianceDocumentTypeSchema,
  documentId: z.string().uuid(),
  irn: irnSchema,
  ackNumber: z.string().trim().min(1).max(64),
  ackDate: z.string().trim().min(1),
  signedQrCode: z.string().trim().min(10).max(16_000),
  signedInvoiceJwt: z.string().trim().max(64_000).nullable().optional(),
  irpProvider: z.string().trim().min(1).max(64).default("MANUAL_NIC_PORTAL"),
});

export const cancelEinvoiceSchema = z.object({
  documentType: complianceDocumentTypeSchema,
  documentId: z.string().uuid(),
  cancelReasonCode: z.enum(["1", "2", "3", "4"]),
  cancelRemarks: z.string().trim().min(2).max(200),
});

export const saveEwayBillSchema = z.object({
  documentType: complianceDocumentTypeSchema,
  documentId: z.string().uuid(),
  supplyType: z.enum(["O", "I"]).default("O"),
  subSupplyType: z.string().trim().min(1).max(4).default("1"),
  transportMode: z.enum(["ROAD", "RAIL", "AIR", "SHIP"]).default("ROAD"),
  distanceKm: z.coerce.number().int().min(0).max(4000).default(0),
  transporterId: z.string().trim().max(32).nullable().optional(),
  transporterName: z.string().trim().max(120).nullable().optional(),
  transportDocNumber: z.string().trim().max(64).nullable().optional(),
  transportDocDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .nullable()
    .optional(),
  vehicleNumber: vehicleNumberSchema.nullable().optional(),
  vehicleType: z.enum(["REGULAR", "ODC"]).default("REGULAR"),
  ewayBillNumber: ewayBillNumberSchema.nullable().optional(),
  ewayBillDate: z.string().trim().nullable().optional(),
  validUntil: z.string().trim().nullable().optional(),
});

export const cancelEwayBillSchema = z.object({
  documentType: complianceDocumentTypeSchema,
  documentId: z.string().uuid(),
  cancelReasonCode: z.enum(["1", "2", "3", "4"]),
  cancelRemarks: z.string().trim().min(2).max(200),
});

export type RecordEinvoiceInput = z.infer<typeof recordEinvoiceSchema>;
export type CancelEinvoiceInput = z.infer<typeof cancelEinvoiceSchema>;
export type SaveEwayBillInput = z.infer<typeof saveEwayBillSchema>;
export type CancelEwayBillInput = z.infer<typeof cancelEwayBillSchema>;
export type ComplianceDocumentLookup = z.infer<typeof complianceDocumentLookupSchema>;
