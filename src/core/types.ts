export const BOX_IDS = ["0003", "0004", "0013", "0596"] as const;
export type BoxId = (typeof BOX_IDS)[number];

export const BOX_LABELS: Record<BoxId, string> = {
  "0003": "Retribuciones dinerarias",
  "0004": "Retribuciones en especie",
  "0013": "Cotizaciones a la Seguridad Social",
  "0596": "Retenciones e ingresos a cuenta",
};

export const BOX_HELP: Record<BoxId, string> = {
  "0003": "Salario bruto dinerario del año (base, pluses, prorrata de pagas extra, teletrabajo, bonus sujetos).",
  "0004": "Valoración de la parte no exenta de retribuciones en especie.",
  "0013": "Cotizaciones pagadas por el trabajador: contingencias comunes, desempleo, formación, horas extra y solidaridad.",
  "0596": "Importe efectivamente retenido de IRPF durante el año.",
};

export const LINE_KINDS = [
  "monetary",
  "in_kind",
  "ss_employee",
  "irpf_withholding",
  "exempt",
  "in_kind_deduction",
  "employer_cost",
  "intermediate_base",
  "other_deduction",
  "ignore",
  "unknown",
] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export const KIND_LABELS: Record<LineKind, string> = {
  monetary: "Dineraria (0003)",
  in_kind: "Especie (0004)",
  ss_employee: "SS empleado (0013)",
  irpf_withholding: "Retención IRPF (0596)",
  exempt: "Exenta / no computa",
  in_kind_deduction: "Deducción en especie (no afecta al neto)",
  employer_cost: "Coste empresa (ignorar)",
  intermediate_base: "Base intermedia (ignorar)",
  other_deduction: "Otra deducción (solo neto)",
  ignore: "Ignorar",
  unknown: "Sin clasificar",
};

export const KIND_TO_BOX: Record<LineKind, BoxId | null> = {
  monetary: "0003",
  in_kind: "0004",
  ss_employee: "0013",
  irpf_withholding: "0596",
  exempt: null,
  in_kind_deduction: null,
  employer_cost: null,
  intermediate_base: null,
  other_deduction: null,
  ignore: null,
  unknown: null,
};

export type LineSource = "manual" | "pdf" | "ocr" | "user";

export const ANCHOR_FIELDS = ["irpfBase", "netPay", "totalDevengos", "totalDeducciones"] as const;
export type AnchorField = (typeof ANCHOR_FIELDS)[number];
export type AnchorSource = "table-totals" | "table-label" | "footer-line" | "manual" | "ambiguous";
export type AnchorSources = Partial<Record<AnchorField, AnchorSource>>;

export interface PayslipLine {
  id: string;
  concept: string;
  amount: number;
  kind: LineKind;
  confidence: number;
  source: LineSource;
  redacted?: boolean;
}

export interface PayslipSnapshot {
  lines: PayslipLine[];
  irpfBase: number | null;
  netPay: number | null;
  totalDevengos: number | null;
  totalDeducciones: number | null;
}

export interface Payslip {
  id: string;
  label: string;
  month: number | null;
  year: number;
  provider: string;
  sourceFile: string | null;
  parseMode?: "table" | "lines" | "ocr";
  headerDetected?: boolean;
  anchorSources?: AnchorSources;
  lines: PayslipLine[];
  irpfBase: number | null;
  netPay: number | null;
  totalDevengos: number | null;
  totalDeducciones: number | null;
  initial?: PayslipSnapshot;
}

export interface Session {
  version: 1;
  year: number;
  payslips: Payslip[];
}

export type Severity = "info" | "warning" | "error";

export interface ValidationIssue {
  severity: Severity;
  code: string;
  message: string;
  payslipId?: string;
}

export interface AggregateResult {
  totals: Record<BoxId, number>;
  exempt: number;
  employerCost: number;
  intermediateBases: number;
  otherDeductions: number;
  inKindDeductions: number;
  unknownCount: number;
  issues: ValidationIssue[];
}

export function makeId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ? `${prefix}-${uuid}` : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function snapshotPayslip(payslip: Payslip): PayslipSnapshot {
  return {
    lines: payslip.lines.map((line) => ({ ...line })),
    irpfBase: payslip.irpfBase,
    netPay: payslip.netPay,
    totalDevengos: payslip.totalDevengos,
    totalDeducciones: payslip.totalDeducciones,
  };
}

export function emptyPayslip(year: number, month: number | null = null): Payslip {
  const payslip: Payslip = {
    id: makeId("payslip"),
    label: "Nómina",
    month,
    year,
    provider: "",
    sourceFile: null,
    lines: [],
    irpfBase: null,
    netPay: null,
    totalDevengos: null,
    totalDeducciones: null,
  };
  payslip.initial = snapshotPayslip(payslip);
  return payslip;
}

export function emptySession(year = new Date().getFullYear()): Session {
  return { version: 1, year, payslips: [] };
}
