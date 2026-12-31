import type {
  AggregateResult,
  AnchorSources,
  LineKind,
  Payslip,
  PayslipLine,
  PayslipSnapshot,
  Session,
  ValidationIssue,
} from "./types";

export interface DiagnosticLine {
  ref: string;
  concept: string;
  amount: number;
  kind: LineKind;
  confidence: number;
  source: PayslipLine["source"];
  redacted?: boolean;
}

export interface DiagnosticSnapshot {
  lines: DiagnosticLine[];
  irpfBase: number | null;
  netPay: number | null;
  totalDevengos: number | null;
  totalDeducciones: number | null;
}

export interface DiagnosticValue {
  concept: string;
  amount: number;
  kind: LineKind;
}

export interface DiagnosticChange {
  line: string;
  change: "concept" | "amount" | "kind" | "added" | "removed";
  before?: string | number | DiagnosticValue;
  after?: string | number | DiagnosticValue;
}

export interface DiagnosticAnchorChange {
  field: "irpfBase" | "netPay" | "totalDevengos" | "totalDeducciones";
  before: number | null;
  after: number | null;
}

export interface DiagnosticIssue {
  severity: ValidationIssue["severity"];
  code: string;
  message: string;
  payslip: string | null;
}

export interface DiagnosticPayslip {
  reference: string;
  month: number | null;
  year: number;
  parseMode?: Payslip["parseMode"];
  headerDetected?: boolean;
  anchorSources?: AnchorSources;
  initialCaptured: boolean;
  initial: DiagnosticSnapshot | null;
  current: DiagnosticSnapshot;
  changes: DiagnosticChange[];
  anchorChanges: DiagnosticAnchorChange[];
}

export interface DiagnosticReport {
  format: "nominas-renta-diagnostic";
  version: 1;
  privacy: string;
  year: number;
  payslips: DiagnosticPayslip[];
  summary: {
    payslipCount: number;
    totals: AggregateResult["totals"];
    exempt: number;
    employerCost: number;
    intermediateBases: number;
    otherDeductions: number;
    inKindDeductions: number;
    unknownCount: number;
  };
  issues: DiagnosticIssue[];
}

const REDACTIONS: Array<[RegExp, string]> = [
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[correo]"],
  [/\bES\d{2}(?:[\s-]?\d{4}){5}\b/gi, "[IBAN]"],
  [/\b(?:\d{8}|[XYZ]\d{7})[A-Z]\b/gi, "[DNI/NIE]"],
  [/\b(?:\+34[\s-]?)?[6789]\d{8}\b/g, "[teléfono]"],
  [/\b\d{16}\b/g, "[tarjeta]"],
];

export function anonymizeText(value: string): string {
  return REDACTIONS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), value);
}

const REDACTED_CONCEPT = "[concepto anonimizado]";

function toDiagnosticLine(line: PayslipLine, ref: string, forceRedacted = false): DiagnosticLine {
  const redacted = forceRedacted || line.redacted === true;
  return {
    ref,
    concept: redacted ? REDACTED_CONCEPT : anonymizeText(line.concept),
    amount: line.amount,
    kind: line.kind,
    confidence: line.confidence,
    source: line.source,
    ...(redacted ? { redacted: true } : {}),
  };
}

function toDiagnosticValue(line: PayslipLine, forceRedacted = false): DiagnosticValue {
  const redacted = forceRedacted || line.redacted === true;
  return {
    concept: redacted ? REDACTED_CONCEPT : anonymizeText(line.concept),
    amount: line.amount,
    kind: line.kind,
  };
}

function toSnapshot(
  snapshot: PayslipSnapshot,
  refs: Map<string, string> | null,
  redactedIds?: Set<string>,
): DiagnosticSnapshot {
  return {
    lines: snapshot.lines.map((line, index) => {
      const ref = refs ? `L${index + 1}` : `N${index + 1}`;
      if (refs) refs.set(line.id, ref);
      return toDiagnosticLine(line, ref, redactedIds?.has(line.id) ?? false);
    }),
    irpfBase: snapshot.irpfBase,
    netPay: snapshot.netPay,
    totalDevengos: snapshot.totalDevengos,
    totalDeducciones: snapshot.totalDeducciones,
  };
}

function toPayslipDiagnostic(payslip: Payslip, index: number): DiagnosticPayslip {
  const initialSnapshot = payslip.initial ?? null;
  const refs = new Map<string, string>();
  const redactedIds = new Set(payslip.lines.filter((line) => line.redacted).map((line) => line.id));
  const initial = initialSnapshot ? toSnapshot(initialSnapshot, refs, redactedIds) : null;

  let addedCount = 0;
  const currentRefs = new Map<string, string>();
  const current: DiagnosticSnapshot = {
    lines: payslip.lines.map((line) => {
      const ref = refs.get(line.id) ?? `N${++addedCount}`;
      currentRefs.set(line.id, ref);
      return toDiagnosticLine(line, ref);
    }),
    irpfBase: payslip.irpfBase,
    netPay: payslip.netPay,
    totalDevengos: payslip.totalDevengos,
    totalDeducciones: payslip.totalDeducciones,
  };

  const changes: DiagnosticChange[] = [];
  if (initialSnapshot) {
    const currentById = new Map(payslip.lines.map((line) => [line.id, line]));
    initialSnapshot.lines.forEach((line, lineIndex) => {
      const ref = `L${lineIndex + 1}`;
      const currentLine = currentById.get(line.id);
      if (!currentLine) {
        changes.push({ line: ref, change: "removed", before: toDiagnosticValue(line) });
        return;
      }

      const beforeRedacted = line.redacted === true || currentLine.redacted === true;
      const beforeConcept = beforeRedacted ? REDACTED_CONCEPT : anonymizeText(line.concept);
      const afterConcept = beforeRedacted ? REDACTED_CONCEPT : anonymizeText(currentLine.concept);
      if (beforeConcept !== afterConcept) {
        changes.push({ line: ref, change: "concept", before: beforeConcept, after: afterConcept });
      }
      if (line.amount !== currentLine.amount) {
        changes.push({ line: ref, change: "amount", before: line.amount, after: currentLine.amount });
      }
      if (line.kind !== currentLine.kind) {
        changes.push({ line: ref, change: "kind", before: line.kind, after: currentLine.kind });
      }
    });

    const initialIds = new Set(initialSnapshot.lines.map((line) => line.id));
    for (const line of payslip.lines) {
      if (!initialIds.has(line.id)) {
        changes.push({
          line: currentRefs.get(line.id) ?? "N?",
          change: "added",
          after: toDiagnosticValue(line),
        });
      }
    }
  }

  const anchorChanges: DiagnosticAnchorChange[] = [];
  if (initialSnapshot) {
    for (const field of ["irpfBase", "netPay", "totalDevengos", "totalDeducciones"] as const) {
      if (initialSnapshot[field] !== payslip[field]) {
        anchorChanges.push({ field, before: initialSnapshot[field], after: payslip[field] });
      }
    }
  }

  return {
    reference: `nomina-${index + 1}`,
    month: payslip.month,
    year: payslip.year,
    parseMode: payslip.parseMode,
    headerDetected: payslip.headerDetected,
    anchorSources: payslip.anchorSources,
    initialCaptured: Boolean(initialSnapshot),
    initial,
    current,
    changes,
    anchorChanges,
  };
}

export function buildDiagnosticReport(session: Session, result: AggregateResult): DiagnosticReport {
  const references = new Map(session.payslips.map((payslip, index) => [payslip.id, `nomina-${index + 1}`]));

  return {
    format: "nominas-renta-diagnostic",
    version: 1,
    privacy:
      "Se omiten etiqueta, empresa, fichero e identificadores. Los textos con correo, DNI/NIE, IBAN, teléfono o tarjeta se redactan. Las líneas marcadas como anonimizadas ocultan su concepto. Revisa los conceptos antes de compartir.",
    year: session.year,
    payslips: session.payslips.map(toPayslipDiagnostic),
    summary: {
      payslipCount: session.payslips.length,
      totals: result.totals,
      exempt: result.exempt,
      employerCost: result.employerCost,
      intermediateBases: result.intermediateBases,
      otherDeductions: result.otherDeductions,
      inKindDeductions: result.inKindDeductions,
      unknownCount: result.unknownCount,
    },
    issues: result.issues.map((issue) => ({
      severity: issue.severity,
      code: issue.code,
      message: anonymizeText(issue.message),
      payslip: issue.payslipId ? references.get(issue.payslipId) ?? null : null,
    })),
  };
}
