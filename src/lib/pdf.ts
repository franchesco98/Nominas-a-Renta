import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { buildPayslipFromTextLines, groupIntoLines, type RawTextItem, type TextLine } from "../core/layout";
import { isLikelyUsefulText } from "../core/text";
import type { Payslip } from "../core/types";

GlobalWorkerOptions.workerSrc = workerSrc;

export interface PdfExtraction {
  lines: TextLine[];
  text: string;
  pageCount: number;
}

export async function extractTextFromPdf(file: File): Promise<PdfExtraction> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = getDocument({
    data,
    useWorkerFetch: false,
  });
  const document = await loadingTask.promise;

  try {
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
      text: texts.join(" "),
      pageCount: document.numPages,
    };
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

export async function importPayslipFromPdf(file: File, year: number): Promise<PdfImportResult> {
  const extraction = await extractTextFromPdf(file);

  if (!isLikelyUsefulText(extraction.text)) {
    return {
      payslip: null,
      needsOcr: true,
      reviewCount: 0,
      pageCount: extraction.pageCount,
      textLength: extraction.text.length,
    };
  }

  const { payslip, reviewCount } = buildPayslipFromTextLines(extraction.lines, {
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
