import { createWorker, OEM } from "tesseract.js";
import workerSrc from "tesseract.js/dist/worker.min.js?url";
import coreSrc from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import { buildPayslipFromTextLines, type TextLine } from "../core/layout";
import { ocrWordsToLines, type OcrWord } from "../core/ocr";
import { PdfPasswordError } from "../core/password";
import type { PdfImportResult } from "./pdf";
import { openPdf, passwordFailure } from "./pdfjs";

interface OcrBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface OcrPageData {
  blocks: Array<{
    paragraphs: Array<{
      lines: Array<{
        words: Array<{ text: string; bbox: OcrBox }>;
      }>;
    }>;
  }> | null;
  text: string;
}

const OCR_DPI_SCALE = 300 / 72;

function wordsFromBlocks(data: OcrPageData, pageNumber: number, pageHeight: number): OcrWord[] {
  const words: OcrWord[] = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          if (!word.text.trim()) continue;
          words.push({
            text: word.text,
            x0: word.bbox.x0,
            y0: word.bbox.y0,
            x1: word.bbox.x1,
            y1: word.bbox.y1,
            page: pageNumber,
            pageHeight,
          });
        }
      }
    }
  }
  return words;
}

function fallbackLines(data: OcrPageData, pageNumber: number, pageHeight: number): TextLine[] {
  const rows = data.text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return rows.map((text, index) => ({
    text,
    page: pageNumber,
    x: 0,
    y: pageHeight - index * 20,
  }));
}

export async function importPayslipFromOcr(file: File, year: number, password?: string): Promise<PdfImportResult> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = openPdf(data, password);
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

  try {
    const pdf = await loadingTask.promise;
    worker = await createWorker("spa", OEM.LSTM_ONLY, {
      workerPath: workerSrc,
      corePath: coreSrc,
      langPath: new URL("tessdata", document.baseURI).href,
      cacheMethod: "none",
      gzip: true,
    });

    const words: OcrWord[] = [];
    const textLines: TextLine[] = [];
    let textLength = 0;

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: OCR_DPI_SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);

      await page.render({ canvas, viewport }).promise;
      const result = await worker.recognize(canvas, {}, { text: true, blocks: true });
      const ocrData = result.data as unknown as OcrPageData;
      textLength += ocrData.text.length;

      const pageWords = wordsFromBlocks(ocrData, pageNumber, canvas.height);
      if (pageWords.length) {
        words.push(...pageWords);
      } else {
        textLines.push(...fallbackLines(ocrData, pageNumber, canvas.height));
      }

      page.cleanup();
      canvas.width = 0;
      canvas.height = 0;
    }

    textLines.push(...ocrWordsToLines(words));
    textLines.sort((a, b) => a.page - b.page || b.y - a.y);

    const { payslip, reviewCount } = buildPayslipFromTextLines(textLines, {
      fileName: file.name,
      year,
      source: "ocr",
    });

    return {
      payslip,
      needsOcr: false,
      reviewCount: Math.max(reviewCount, payslip.lines.length),
      pageCount: pdf.numPages,
      textLength,
    };
  } catch (error) {
    const reason = passwordFailure(error);
    if (reason) throw new PdfPasswordError(reason);
    throw error;
  } finally {
    if (worker) await worker.terminate();
    await loadingTask.destroy();
  }
}
