import { groupIntoLines, type GroupOptions, type RawTextItem, type TextLine } from "./layout";

export interface OcrWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  page?: number;
  pageHeight: number;
}

const OCR_ROW_TOLERANCE = 12;
const OCR_COLUMN_GAP = 50;

export function ocrWordsToItems(words: OcrWord[]): RawTextItem[] {
  return words
    .filter((word) => word.text.trim().length > 0)
    .map((word) => ({
      str: word.text,
      x: word.x0,
      y: word.pageHeight - word.y0,
      width: Math.max(1, word.x1 - word.x0),
      height: Math.max(1, word.y1 - word.y0),
      page: word.page ?? 1,
    }));
}

export function ocrWordsToLines(words: OcrWord[], options: GroupOptions = {}): TextLine[] {
  return groupIntoLines(ocrWordsToItems(words), {
    rowTolerance: options.rowTolerance ?? OCR_ROW_TOLERANCE,
    columnGap: options.columnGap ?? OCR_COLUMN_GAP,
  });
}
