import { parseAmount } from "./text";

export type VlmSection = "devengos" | "deducciones";

export interface VlmLine {
  section: VlmSection;
  concept: string;
  amount: number;
}

export interface VlmExtraction {
  lines: VlmLine[];
  irpfBase: number | null;
  netPay: number | null;
  totalDevengos: number | null;
  totalDeducciones: number | null;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOptionalAmount(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Importe no finito.");
    return Math.round(value * 100) / 100;
  }
  if (typeof value === "string") {
    const parsed = parseAmount(value);
    if (parsed === null) throw new Error(`Importe no válido: ${value}`);
    return parsed;
  }
  throw new Error("Importe con un tipo no válido.");
}

function parseRequiredAmount(value: unknown, index: number): number {
  const parsed = parseOptionalAmount(value);
  if (parsed === null) throw new Error(`La línea ${index + 1} no tiene importe.`);
  return parsed;
}

function parseSection(value: unknown, index: number): VlmSection {
  if (value === "devengos" || value === "deducciones") return value;
  throw new Error(`La línea ${index + 1} tiene una sección no válida.`);
}

function extractJsonObject(raw: string): string {
  const withoutFence = raw
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  const start = withoutFence.indexOf("{");
  const end = withoutFence.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("El modelo no devolvió un objeto JSON.");
  return withoutFence.slice(start, end + 1);
}

/**
 * Parses the JSON returned by the local VLM. It is deliberately strict about
 * the shape, but accepts Spanish-formatted amount strings because small models
 * sometimes quote numbers.
 */
export function parseVlmExtraction(raw: string): VlmExtraction {
  let data: unknown;
  try {
    data = JSON.parse(extractJsonObject(raw));
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("El modelo no devolvió")) throw error;
    throw new Error("El modelo no devolvió JSON válido.");
  }

  if (!isRecord(data)) throw new Error("La respuesta del modelo no es un objeto JSON.");
  if (!Array.isArray(data.lines) || data.lines.length === 0) {
    throw new Error("La respuesta del modelo no contiene líneas.");
  }

  const lines = data.lines.map((entry, index): VlmLine => {
    if (!isRecord(entry)) throw new Error(`La línea ${index + 1} no es un objeto.`);
    if (typeof entry.concept !== "string" || !entry.concept.trim()) {
      throw new Error(`La línea ${index + 1} no tiene concepto.`);
    }
    return {
      section: parseSection(entry.section, index),
      concept: entry.concept.trim(),
      amount: parseRequiredAmount(entry.amount, index),
    };
  });

  return {
    lines,
    irpfBase: parseOptionalAmount(data.irpfBase),
    netPay: parseOptionalAmount(data.netPay),
    totalDevengos: parseOptionalAmount(data.totalDevengos),
    totalDeducciones: parseOptionalAmount(data.totalDeducciones),
  };
}
