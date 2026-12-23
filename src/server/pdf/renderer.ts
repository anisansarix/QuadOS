import path from "node:path";
import pdfmake from "pdfmake";
import type { TDocumentDefinitions } from "pdfmake/interfaces";

export interface PdfRenderer {
  renderPdf(docDefinition: TDocumentDefinitions): Promise<Buffer>;
}

let initialized = false;

function ensurePdfMakeInitialized() {
  if (initialized) return;

  // SSRF protection: forbid pdfmake from fetching any remote http/https URLs
  if (typeof pdfmake.setUrlAccessPolicy === "function") {
    pdfmake.setUrlAccessPolicy(() => false);
  }

  const fontsDir = path.join(process.cwd(), "node_modules", "pdfmake", "fonts", "Roboto");
  const resolvedFontsDir = path.resolve(fontsDir);

  // Restrict local filesystem access strictly to bundled Roboto font files
  if (typeof pdfmake.setLocalAccessPolicy === "function") {
    pdfmake.setLocalAccessPolicy((filePath: string) =>
      path.resolve(filePath).startsWith(resolvedFontsDir + path.sep),
    );
  }

  pdfmake.addFonts({
    Roboto: {
      normal: path.join(fontsDir, "Roboto-Regular.ttf"),
      bold: path.join(fontsDir, "Roboto-Medium.ttf"),
      italics: path.join(fontsDir, "Roboto-Italic.ttf"),
      bolditalics: path.join(fontsDir, "Roboto-MediumItalic.ttf"),
    },
  });

  initialized = true;
}

export class PdfMakeRenderer implements PdfRenderer {
  async renderPdf(docDefinition: TDocumentDefinitions): Promise<Buffer> {
    ensurePdfMakeInitialized();
    const pdfDoc = pdfmake.createPdf(docDefinition);
    const rawBuffer = await pdfDoc.getBuffer();
    return Buffer.isBuffer(rawBuffer) ? rawBuffer : Buffer.from(rawBuffer);
  }
}

export const defaultPdfRenderer: PdfRenderer = new PdfMakeRenderer();
