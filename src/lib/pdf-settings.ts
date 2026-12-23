import { z } from "zod";

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Accent color must be a 6-digit hex color (e.g., #0F172A)");

const logoDataUrlSchema = z
  .string()
  .trim()
  .max(200_000, "Logo image data URL must not exceed 200,000 characters")
  .regex(
    /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/,
    "Logo must be a base64-encoded PNG or JPEG data URL (remote URLs are not permitted)",
  );

const ifscSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid Indian IFSC code format");

const upiIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/, "Invalid UPI ID (VPA) format");

export const companyPdfSettingsSchema = z.object({
  accentColor: hexColorSchema.default("#0F172A"),
  headerTitle: z.string().trim().min(1).max(60).default("TAX INVOICE"),
  tagline: z.string().trim().max(140).nullable().optional(),
  logoDataUrl: logoDataUrlSchema.nullable().optional(),
  showHsnSummary: z.boolean().default(true),
  showBankDetails: z.boolean().default(true),
  showUpiQr: z.boolean().default(false),
  showSignatureBlock: z.boolean().default(true),
  showNotesAndTerms: z.boolean().default(true),
  bankDetails: z
    .object({
      bankName: z.string().trim().max(120).nullable().optional(),
      accountHolderName: z.string().trim().max(120).nullable().optional(),
      accountNumber: z.string().trim().max(40).nullable().optional(),
      ifscCode: ifscSchema.nullable().optional(),
      branchName: z.string().trim().max(120).nullable().optional(),
    })
    .optional(),
  upiId: upiIdSchema.nullable().optional(),
  authorizedSignatoryLabel: z.string().trim().min(1).max(80).default("Authorized Signatory"),
  footerNote: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .default("This is a computer-generated document."),
});

export type CompanyPdfSettings = z.infer<typeof companyPdfSettingsSchema>;
export type UpdateCompanyPdfSettingsInput = Partial<CompanyPdfSettings>;

export const DEFAULT_COMPANY_PDF_SETTINGS: CompanyPdfSettings = {
  accentColor: "#0F172A",
  headerTitle: "TAX INVOICE",
  tagline: null,
  logoDataUrl: null,
  showHsnSummary: true,
  showBankDetails: true,
  showUpiQr: false,
  showSignatureBlock: true,
  showNotesAndTerms: true,
  bankDetails: {},
  upiId: null,
  authorizedSignatoryLabel: "Authorized Signatory",
  footerNote: "This is a computer-generated document.",
};

export function mergeCompanyPdfSettings(raw: unknown): CompanyPdfSettings {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const merged = {
    ...DEFAULT_COMPANY_PDF_SETTINGS,
    ...input,
    bankDetails: {
      ...DEFAULT_COMPANY_PDF_SETTINGS.bankDetails,
      ...(input.bankDetails && typeof input.bankDetails === "object"
        ? (input.bankDetails as Record<string, unknown>)
        : {}),
    },
  };
  const parsed = companyPdfSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_COMPANY_PDF_SETTINGS;
}
