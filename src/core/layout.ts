import { defaultClassifier, type Classifier } from "./classify";
import { normalizeConcept, parseAmount, parseTrailingAmount, detectMonth } from "./text";
import { makeId, snapshotPayslip, type AnchorSources, type AnchorSource, type Payslip, type PayslipLine } from "./types";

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
  totalDevengos: number | null;
  totalDeducciones: number | null;
}

const ROW_TOLERANCE = 3;
const COLUMN_GAP = 40;
const ANCHOR_TOLERANCE = 0.05;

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
  let totalDevengos: number | null = null;
  let totalDeducciones: number | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const normalized = normalizeConcept(lines[index].text);

    if (irpfBase === null && /\bbase sujeta(?: a retencion)?(?: del? irpf)?\b/.test(normalized)) {
      irpfBase = findAmountForLine(lines, index);
    }
    if (netPay === null && /\b(liquido a percibir|liquido|neto a percibir|neto)\b/.test(normalized)) {
      netPay = findAmountForLine(lines, index);
    }
  }

  return { irpfBase, netPay, totalDevengos, totalDeducciones };
}

export interface RawTextRow {
  page: number;
  y: number;
  items: RawTextItem[];
}

export function groupIntoRows(items: RawTextItem[], options: GroupOptions = {}): RawTextRow[] {
  const rowTolerance = options.rowTolerance ?? ROW_TOLERANCE;
  const sorted = [...items]
    .filter((item) => item.str.trim().length > 0)
    .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);

  const rows: RawTextRow[] = [];
  let page = sorted[0]?.page ?? 1;
  let row: RawTextItem[] = [];
  let rowY = sorted[0]?.y ?? 0;

  const flush = () => {
    if (!row.length) return;
    rows.push({ page, y: rowY, items: [...row].sort((a, b) => a.x - b.x) });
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

  return rows;
}

interface MainTableColumns {
  headerIndex: number;
  conceptX: number;
  devengoX: number;
  deduccionX: number;
}

function findMainTableColumns(rows: RawTextRow[]): MainTableColumns | null {
  const findHeader = (pattern: RegExp): { x: number; rowIndex: number } | null => {
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      for (const item of rows[rowIndex].items) {
        if (pattern.test(normalizeConcept(item.str))) {
          return { x: item.x, rowIndex };
        }
      }
    }
    return null;
  };

  const concept = findHeader(/^conceptos?$/);
  const devengo = findHeader(/^devengos?$/);
  const deduccion = findHeader(/^deduccion(?:es)?$/);
  if (!concept || !devengo || !deduccion) return null;
  if (!(concept.x < devengo.x && devengo.x < deduccion.x)) return null;

  return {
    headerIndex: Math.max(concept.rowIndex, devengo.rowIndex, deduccion.rowIndex),
    conceptX: concept.x,
    devengoX: devengo.x,
    deduccionX: deduccion.x,
  };
}

function rowConcept(row: RawTextRow, maxX: number): string {
  return row.items
    .filter((item) => item.x < maxX && /[a-z]/i.test(item.str))
    .map((item) => item.str)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function rowAmount(row: RawTextRow, minX: number, maxX: number): number | null {
  const amounts = row.items
    .filter((item) => item.x >= minX && item.x < maxX)
    .map((item) => parseAmount(item.str))
    .filter((amount): amount is number => amount !== null);
  return amounts[0] ?? null;
}

function findLabelAmount(rows: RawTextRow[], pattern: RegExp): number | null {
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const text = normalizeConcept(row.items.map((item) => item.str).join(" "));
    if (!pattern.test(text)) continue;

    for (const candidate of [row, rows[index + 1]]) {
      if (!candidate) continue;
      const amount = candidate.items
        .filter((item) => parseAmount(item.str) !== null)
        .map((item) => parseAmount(item.str))
        .find((value): value is number => value !== null);
      if (amount !== undefined) return amount;
    }
  }
  return null;
}

function findTotals(rows: RawTextRow[]): {
  totalDevengos: number | null;
  totalDeducciones: number | null;
  netPay: number | null;
} {
  let totalDevengos: number | null = null;
  let totalDeducciones: number | null = null;
  let netPay: number | null = null;

  for (let index = 0; index < rows.length; index += 1) {
    const text = normalizeConcept(rows[index].items.map((item) => item.str).join(" "));

    if (totalDevengos === null && totalDeducciones === null && text.includes("total devengo") && text.includes("total dedu")) {
      const row = rows[index + 1] ?? rows[index];
      const amounts = row.items
        .filter((item) => parseAmount(item.str) !== null)
        .sort((a, b) => a.x - b.x)
        .map((item) => parseAmount(item.str))
        .filter((amount): amount is number => amount !== null);
      totalDevengos = amounts[0] ?? null;
      totalDeducciones = amounts[1] ?? null;
    }

    if (netPay === null && text.includes("liquido") && text.includes("percibir")) {
      const labelItems = rows[index].items.filter((item) => {
        const normalized = normalizeConcept(item.str);
        return normalized.includes("liquido") || normalized.includes("percibir");
      });
      const candidates = [...rows[index].items, ...(rows[index + 1]?.items ?? [])]
        .filter((item) => parseAmount(item.str) !== null)
        .sort((a, b) => a.x - b.x);
      const labelRight = labelItems.length
        ? Math.max(...labelItems.map((item) => item.x + item.width))
        : 0;
      const afterLabel = labelItems.length
        ? candidates.filter((item) => item.x >= labelRight)
        : candidates;
      const selected = afterLabel.length
        ? afterLabel[afterLabel.length - 1]
        : candidates[candidates.length - 1];
      netPay = selected ? parseAmount(selected.str) : null;
    }
  }

  return { totalDevengos, totalDeducciones, netPay };
}

function isMainTableStop(text: string): boolean {
  return (
    text.includes("determinacion") ||
    text.includes("bases de cotizacion") ||
    text.includes("total devengo") ||
    text.includes("total dedu")
  );
}

function inferAmountBoundary(rows: RawTextRow[], startIndex: number, devengoMin: number): number | null {
  const items: Array<{ x: number; right: number }> = [];
  for (let index = startIndex; index < rows.length; index += 1) {
    const row = rows[index];
    const text = normalizeConcept(row.items.map((item) => item.str).join(" "));
    if (isMainTableStop(text)) break;
    if (!rowConcept(row, Number.POSITIVE_INFINITY)) continue;

    for (const item of row.items) {
      if (item.x < devengoMin || parseAmount(item.str) === null) continue;
      items.push({ x: item.x, right: item.x + item.width });
    }
  }
  if (items.length < 2) return null;

  items.sort((a, b) => a.right - b.right);
  let bestGap = 0;
  let split = -1;
  for (let index = 1; index < items.length; index += 1) {
    const gap = items[index].right - items[index - 1].right;
    if (gap > bestGap) {
      bestGap = gap;
      split = index;
    }
  }
  if (bestGap < 20 || split <= 0) return null;

  const lower = items.slice(0, split);
  const upper = items.slice(split);
  const maxLowerRight = Math.max(...lower.map((item) => item.right));
  const minUpperLeft = Math.min(...upper.map((item) => item.x));
  return (maxLowerRight + minUpperLeft) / 2;
}

export function buildPayslipFromRawItems(
  items: RawTextItem[],
  options: BuildPayslipOptions,
): BuildPayslipResult | null {
  const rows = groupIntoRows(items);
  const columns = findMainTableColumns(rows);
  if (!columns) return null;

  const classifier = options.classifier ?? defaultClassifier;
  const payslip: Payslip = {
    id: makeId("payslip"),
    label: options.fileName.replace(/\.pdf$/i, "") || "Nómina",
    month: detectMonth(`${options.fileName} ${items.map((item) => item.str).join(" ")}`),
    year: options.year,
    provider: "",
    sourceFile: options.fileName,
    parseMode: "table",
    headerDetected: true,
    lines: [],
    irpfBase: null,
    netPay: null,
    totalDevengos: null,
    totalDeducciones: null,
  };

  let reviewCount = 0;
  const devengoMin = (columns.conceptX + columns.devengoX) / 2;
  const amountBoundary =
    inferAmountBoundary(rows, columns.headerIndex + 1, devengoMin) ??
    (columns.devengoX + columns.deduccionX) / 2;

  for (let index = columns.headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index];
    const fullText = normalizeConcept(row.items.map((item) => item.str).join(" "));
    if (isMainTableStop(fullText)) break;

    const concept = rowConcept(row, amountBoundary);
    const devengo = rowAmount(row, devengoMin, amountBoundary);
    const deduccion = rowAmount(row, amountBoundary, Number.POSITIVE_INFINITY);
    if (!concept || (devengo === null && deduccion === null)) continue;
    if (concept.startsWith("pago por transferencia")) continue;

    const addLine = (amount: number, section: "devengos" | "deducciones") => {
      const classification = classifier.classify({ concept, section });
      if (classification.kind === "ignore" || classification.kind === "intermediate_base") return;

      payslip.lines.push({
        id: makeId("line"),
        concept,
        amount: Math.abs(amount),
        kind: classification.kind,
        confidence: classification.confidence,
        source: options.source ?? "pdf",
      });
      if (classification.kind === "unknown" || classification.confidence < 0.7) reviewCount += 1;
    };

    if (devengo !== null) addLine(devengo, "devengos");
    if (deduccion !== null) addLine(deduccion, "deducciones");
  }

  if (payslip.lines.length === 0) return null;

  const anchors = extractFooterAnchors(groupIntoLines(items));
  const totals = findTotals(rows);
  const labelBase = findLabelAmount(rows, /base sujeta a retencion/);
  const netFromTotals = totals.netPay;
  const netFromFooter = anchors.netPay;
  let netPay = netFromTotals ?? netFromFooter;
  let netSource: AnchorSource | undefined =
    netFromTotals !== null ? "table-totals" : netFromFooter !== null ? "footer-line" : undefined;
  if (
    netPay !== null &&
    totals.totalDevengos !== null &&
    totals.totalDeducciones !== null &&
    Math.abs(netPay - (totals.totalDevengos - totals.totalDeducciones)) > ANCHOR_TOLERANCE
  ) {
    netPay = null;
    netSource = "ambiguous";
  }

  payslip.irpfBase = labelBase ?? anchors.irpfBase;
  payslip.netPay = netPay;
  payslip.totalDevengos = totals.totalDevengos;
  payslip.totalDeducciones = totals.totalDeducciones;
  const anchorSources: AnchorSources = {};
  if (labelBase !== null) anchorSources.irpfBase = "table-label";
  else if (anchors.irpfBase !== null) anchorSources.irpfBase = "footer-line";
  if (netSource) anchorSources.netPay = netSource;
  if (totals.totalDevengos !== null) anchorSources.totalDevengos = "table-totals";
  if (totals.totalDeducciones !== null) anchorSources.totalDeducciones = "table-totals";
  payslip.anchorSources = anchorSources;
  payslip.initial = snapshotPayslip(payslip);

  return { payslip, reviewCount };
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
    parseMode: options.source === "ocr" ? "ocr" : "lines",
    headerDetected: false,
    lines: [],
    irpfBase: null,
    netPay: null,
    totalDevengos: null,
    totalDeducciones: null,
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
  payslip.totalDevengos = anchors.totalDevengos;
  payslip.totalDeducciones = anchors.totalDeducciones;
  const anchorSources: AnchorSources = {};
  if (anchors.irpfBase !== null) anchorSources.irpfBase = "footer-line";
  if (anchors.netPay !== null) anchorSources.netPay = "footer-line";
  if (anchors.totalDevengos !== null) anchorSources.totalDevengos = "footer-line";
  if (anchors.totalDeducciones !== null) anchorSources.totalDeducciones = "footer-line";
  payslip.anchorSources = anchorSources;
  payslip.initial = snapshotPayslip(payslip);

  return { payslip, reviewCount };
}
