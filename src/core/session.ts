import { ANCHOR_FIELDS, LINE_KINDS, type AnchorSources, type LineKind, type Payslip, type PayslipLine, type PayslipSnapshot, type Session } from "./types";

const SOURCES = ["manual", "pdf", "ocr", "user"] as const;
const ANCHOR_SOURCES = ["table-totals", "table-label", "footer-line", "manual", "ambiguous"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function parseOptionalNumber(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error("Total inválido");
}

function parseAnchorSources(value: unknown): AnchorSources | undefined {
  if (!isRecord(value)) return undefined;
  const sources: AnchorSources = {};
  for (const field of ANCHOR_FIELDS) {
    const source = value[field];
    if (typeof source === "string" && ANCHOR_SOURCES.includes(source as (typeof ANCHOR_SOURCES)[number])) {
      sources[field] = source as AnchorSources[typeof field];
    }
  }
  return Object.keys(sources).length > 0 ? sources : undefined;
}

function parseLine(raw: unknown): PayslipLine {
  if (!isRecord(raw)) throw new Error("Línea de nómina inválida");
  if (typeof raw.id !== "string" || typeof raw.concept !== "string") throw new Error("Falta el concepto de una línea");
  if (typeof raw.amount !== "number" || !Number.isFinite(raw.amount)) throw new Error("Importe inválido");
  if (typeof raw.kind !== "string" || !LINE_KINDS.includes(raw.kind as LineKind)) throw new Error("Categoría inválida");
  if (typeof raw.confidence !== "number" || !Number.isFinite(raw.confidence)) throw new Error("Confianza inválida");
  if (typeof raw.source !== "string" || !SOURCES.includes(raw.source as (typeof SOURCES)[number])) {
    throw new Error("Origen de línea inválido");
  }

  return {
    id: raw.id,
    concept: raw.concept,
    amount: raw.amount,
    kind: raw.kind as LineKind,
    confidence: raw.confidence,
    source: raw.source as PayslipLine["source"],
    ...(raw.redacted === true ? { redacted: true } : {}),
  };
}

function parseSnapshot(raw: unknown): PayslipSnapshot {
  if (!isRecord(raw)) throw new Error("Estado inicial inválido");
  if (!Array.isArray(raw.lines)) throw new Error("Líneas iniciales inválidas");
  if (!isNumberOrNull(raw.irpfBase) || !isNumberOrNull(raw.netPay)) throw new Error("Totales iniciales inválidos");

  return {
    lines: raw.lines.map(parseLine),
    irpfBase: raw.irpfBase,
    netPay: raw.netPay,
    totalDevengos: parseOptionalNumber(raw.totalDevengos),
    totalDeducciones: parseOptionalNumber(raw.totalDeducciones),
  };
}

function parsePayslip(raw: unknown): Payslip {
  if (!isRecord(raw)) throw new Error("Nómina inválida");
  if (typeof raw.id !== "string" || typeof raw.label !== "string") throw new Error("Faltan datos de la nómina");
  if (!isNumberOrNull(raw.month) || raw.month !== null && (raw.month < 1 || raw.month > 12)) throw new Error("Mes inválido");
  if (typeof raw.year !== "number" || !Number.isFinite(raw.year)) throw new Error("Año inválido");
  if (typeof raw.provider !== "string") throw new Error("Proveedor inválido");
  if (raw.sourceFile !== null && typeof raw.sourceFile !== "string") throw new Error("Fichero de origen inválido");
  if (!Array.isArray(raw.lines)) throw new Error("Líneas inválidas");
  if (!isNumberOrNull(raw.irpfBase) || !isNumberOrNull(raw.netPay)) throw new Error("Totales de nómina inválidos");

  const payslip: Payslip = {
    id: raw.id,
    label: raw.label,
    month: raw.month,
    year: raw.year,
    provider: raw.provider,
    sourceFile: raw.sourceFile,
    ...(raw.parseMode === "table" || raw.parseMode === "lines" || raw.parseMode === "ocr"
      ? { parseMode: raw.parseMode }
      : {}),
    ...(typeof raw.headerDetected === "boolean" ? { headerDetected: raw.headerDetected } : {}),
    ...(parseAnchorSources(raw.anchorSources) ? { anchorSources: parseAnchorSources(raw.anchorSources) } : {}),
    lines: raw.lines.map(parseLine),
    irpfBase: raw.irpfBase,
    netPay: raw.netPay,
    totalDevengos: parseOptionalNumber(raw.totalDevengos),
    totalDeducciones: parseOptionalNumber(raw.totalDeducciones),
  };

  if (raw.initial !== undefined && raw.initial !== null) {
    payslip.initial = parseSnapshot(raw.initial);
  }

  return payslip;
}

export function serializeSession(session: Session): string {
  return JSON.stringify(session, null, 2);
}

export function parseSession(text: string): Session {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("El fichero no es un JSON válido");
  }

  if (!isRecord(raw) || raw.version !== 1) throw new Error("Versión de sesión no soportada");
  if (typeof raw.year !== "number" || !Number.isFinite(raw.year)) throw new Error("Año de sesión inválido");
  if (!Array.isArray(raw.payslips)) throw new Error("Lista de nóminas inválida");

  return {
    version: 1,
    year: raw.year,
    payslips: raw.payslips.map(parsePayslip),
  };
}
