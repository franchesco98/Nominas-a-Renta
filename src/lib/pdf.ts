import {
  buildPayslipFromRawItems,
  buildPayslipFromTextLines,
  groupIntoLines,
  type RawTextItem,
  type TextLine,
} from "../core/layout";
import { PdfPasswordError } from "../core/password";
import { isLikelyUsefulText } from "../core/text";
import type { Payslip } from "../core/types";
import { openPdf, passwordFailure } from "./pdfjs";

export interface PdfExtraction {
  lines: TextLine[];
  items: RawTextItem[];
  text: string;
  pageCount: number;
}

export async function extractTextFromPdf(file: File, password?: string): Promise<PdfExtraction> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = openPdf(data, password);

  try {
    const document = await loadingTask.promise;
    const items: RawTextItem[] = [];
    const texts: string[] = [];

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();

      for (const raw of content.items) {
        if (!("str" in raw)) continue;
        const text = raw.str;
        if (!text.trim()) continue;

        const transform = raw.transform as number[];
        items.push({
          str: text,
          x: transform[4] ?? 0,
          y: transform[5] ?? 0,
          width: raw.width,
          height: raw.height,
          page: pageNumber,
        });
        texts.push(text);
      }
    }

    return {
      lines: groupIntoLines(items),
      items,
      text: texts.join(" "),
      pageCount: document.numPages,
    };
  } catch (error) {
    const reason = passwordFailure(error);
    if (reason) throw new PdfPasswordError(reason);
    throw error;
  } finally {
    await loadingTask.destroy();
  }
}

export interface PdfImportResult {
  payslip: Payslip | null;
  needsOcr: boolean;
  reviewCount: number;
  pageCount: number;
  textLength: number;
}

export async function importPayslipFromPdf(file: File, year: number, password?: string): Promise<PdfImportResult> {
  const extraction = await extractTextFromPdf(file, password);

  if (!isLikelyUsefulText(extraction.text)) {
    const { importPayslipFromOcr } = await import("./ocr");
    return importPayslipFromOcr(file, year, password);
  }

  const { payslip, reviewCount } =
    buildPayslipFromRawItems(extraction.items, {
      fileName: file.name,
      year,
    }) ??
    buildPayslipFromTextLines(extraction.lines, {
      fileName: file.name,
      year,
    });

  return {
    payslip,
    needsOcr: false,
    reviewCount,
    pageCount: extraction.pageCount,
    textLength: extraction.text.length,
  };
}
