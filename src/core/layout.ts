import { defaultClassifier, type Classifier } from "./classify";
import { normalizeConcept, parseAmount, parseTrailingAmount, detectMonth } from "./text";
import { makeId, snapshotPayslip, type Payslip, type PayslipLine } from "./types";

export interface RawTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  page: number;
}

export interface TextLine {
  text: string;
  page: number;
  x: number;
  y: number;
}

export interface FooterAnchors {
  irpfBase: number | null;
  netPay: number | null;
}

const ROW_TOLERANCE = 3;
const COLUMN_GAP = 40;

export interface GroupOptions {
  rowTolerance?: number;
  columnGap?: number;
}

function isAmountOnly(text: string): boolean {
  return parseAmount(text.trim()) !== null;
}

function splitCells(row: RawTextItem[], columnGap: number): RawTextItem[][] {
  const cells: RawTextItem[][] = [];
  for (const item of row) {
    const current = cells[cells.length - 1];
    const previous = current?.[current.length - 1];
    if (!current || !previous || item.x - (previous.x + previous.width) > columnGap) {
      cells.push([item]);
    } else {
      current.push(item);
    }
  }
  return cells;
}

function cellText(cell: RawTextItem[]): string {
  return cell
    .map((item) => item.str)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeCells(cells: RawTextItem[][]): string[] {
  const segments: string[] = [];
  let current = "";

  for (const cell of cells) {
    const text = cellText(cell);
    if (!text) continue;

    if (current && isAmountOnly(text) && parseTrailingAmount(current) === null) {
      current = `${current} ${text}`;
    } else {
      if (current) segments.push(current);
      current = text;
    }
  }
  if (current) segments.push(current);
  return segments;
}

export function groupIntoLines(items: RawTextItem[], options: GroupOptions = {}): TextLine[] {
  const rowTolerance = options.rowTolerance ?? ROW_TOLERANCE;
  const columnGap = options.columnGap ?? COLUMN_GAP;
  const sorted = [...items]
    .filter((item) => item.str.trim().length > 0)
    .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);

  const lines: TextLine[] = [];
  let page = sorted[0]?.page ?? 1;
  let row: RawTextItem[] = [];
  let rowY = sorted[0]?.y ?? 0;

  const flush = () => {
    if (!row.length) return;
    const ordered = [...row].sort((a, b) => a.x - b.x);
    for (const text of mergeCells(splitCells(ordered, columnGap))) {
      lines.push({ text, page, x: ordered[0]?.x ?? 0, y: rowY });
    }
    row = [];
  };

  for (const item of sorted) {
    if (item.page !== page || Math.abs(item.y - rowY) > rowTolerance) {
      flush();
      page = item.page;
      rowY = item.y;
    }
    row.push(item);
  }
  flush();

  return lines;
}

function findAmountForLine(lines: TextLine[], index: number): number | null {
  const sameLine = parseTrailingAmount(lines[index]?.text ?? "");
  if (sameLine) return sameLine.amount;

  const next = lines[index + 1];
  if (next && isAmountOnly(next.text)) return parseAmount(next.text);
  return null;
}

export function extractFooterAnchors(lines: TextLine[]): FooterAnchors {
  let irpfBase: number | null = null;
  let netPay: number | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const normalized = normalizeConcept(lines[index].text);

    if (irpfBase === null && /\bbase sujeta(?: a retencion)?(?: del? irpf)?\b/.test(normalized)) {
      irpfBase = findAmountForLine(lines, index);
    }
    if (netPay === null && /\b(liquido a percibir|liquido|neto a percibir|neto)\b/.test(normalized)) {
      netPay = findAmountForLine(lines, index);
    }
  }

  return { irpfBase, netPay };
}

export interface BuildPayslipOptions {
  fileName: string;
  year: number;
  classifier?: Classifier;
  source?: "pdf" | "ocr";
}

export interface BuildPayslipResult {
  payslip: Payslip;
  reviewCount: number;
}

export function buildPayslipFromTextLines(
  lines: TextLine[],
  options: BuildPayslipOptions,
): BuildPayslipResult {
  const classifier = options.classifier ?? defaultClassifier;
  const payslip: Payslip = {
    id: makeId("payslip"),
    label: options.fileName.replace(/\.pdf$/i, "") || "Nómina",
    month: detectMonth(`${options.fileName} ${lines.map((line) => line.text).join(" ")}`),
    year: options.year,
    provider: "",
    sourceFile: options.fileName,
    lines: [],
    irpfBase: null,
    netPay: null,
  };

  let reviewCount = 0;
  for (const textLine of lines) {
    const parsed = parseTrailingAmount(textLine.text);
    if (!parsed) continue;

    const classification = classifier.classify({ concept: parsed.concept });
    if (classification.kind === "ignore" || classification.kind === "intermediate_base") continue;

    const line: PayslipLine = {
      id: makeId("line"),
      concept: parsed.concept,
      amount: Math.abs(parsed.amount),
      kind: classification.kind,
      confidence: classification.confidence,
      source: options.source ?? "pdf",
    };
    payslip.lines.push(line);
    if (classification.kind === "unknown" || classification.confidence < 0.7) reviewCount += 1;
  }

  const anchors = extractFooterAnchors(lines);
  payslip.irpfBase = anchors.irpfBase;
  payslip.netPay = anchors.netPay;
  payslip.initial = snapshotPayslip(payslip);

  return { payslip, reviewCount };
}
