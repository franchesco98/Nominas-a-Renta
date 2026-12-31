import { BOX_IDS, KIND_TO_BOX, type AggregateResult, type BoxId, type Payslip, type PayslipLine, type ValidationIssue } from "./types";

const TOLERANCE = 0.05;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function sumKind(lines: PayslipLine[], kind: PayslipLine["kind"]): number {
  return lines.filter((line) => line.kind === kind).reduce((sum, line) => sum + line.amount, 0);
}

function money(value: number): string {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(value);
}

export function aggregate(payslips: Payslip[]): AggregateResult {
  const totals = Object.fromEntries(BOX_IDS.map((box) => [box, 0])) as Record<BoxId, number>;
  const issues: ValidationIssue[] = [];
  let exempt = 0;
  let employerCost = 0;
  let intermediateBases = 0;
  let otherDeductions = 0;
  let inKindDeductions = 0;
  let unknownCount = 0;

  for (const payslip of payslips) {
    const byKind = {
      monetary: sumKind(payslip.lines, "monetary"),
      inKind: sumKind(payslip.lines, "in_kind"),
      ss: sumKind(payslip.lines, "ss_employee"),
      irpf: sumKind(payslip.lines, "irpf_withholding"),
      exempt: sumKind(payslip.lines, "exempt"),
      otherDeductions: sumKind(payslip.lines, "other_deduction"),
      inKindDeduction: sumKind(payslip.lines, "in_kind_deduction"),
      unknown: sumKind(payslip.lines, "unknown"),
    };

    for (const line of payslip.lines) {
      const box = KIND_TO_BOX[line.kind];
      if (box) {
        totals[box] += line.amount;
      } else if (line.kind === "exempt") {
        exempt += line.amount;
      } else if (line.kind === "employer_cost") {
        employerCost += line.amount;
      } else if (line.kind === "intermediate_base") {
        intermediateBases += line.amount;
      } else if (line.kind === "other_deduction") {
        otherDeductions += line.amount;
      } else if (line.kind === "in_kind_deduction") {
        inKindDeductions += line.amount;
      } else if (line.kind === "unknown") {
        unknownCount += 1;
      }
    }

    if (payslip.irpfBase !== null) {
      const withInKind = byKind.monetary + byKind.inKind;
      const withoutInKind = byKind.monetary;
      if (
        Math.abs(withInKind - payslip.irpfBase) > TOLERANCE &&
        Math.abs(withoutInKind - payslip.irpfBase) > TOLERANCE
      ) {
        issues.push({
          severity: "warning",
          code: "base-mismatch",
          payslipId: payslip.id,
          message: `Base sujeta a retención: la nómina declara ${money(payslip.irpfBase)} y las líneas suman ${money(withInKind)} (o ${money(withoutInKind)} sin especie). Revisa conceptos exentos, en especie o sin clasificar.`,
        });
      }
    }

    if (payslip.netPay !== null) {
      const expectedNet = byKind.monetary - byKind.ss - byKind.irpf - byKind.otherDeductions;
      if (Math.abs(expectedNet - payslip.netPay) > TOLERANCE) {
        const netFromDeclaredTotals =
          payslip.totalDevengos !== null && payslip.totalDeducciones !== null
            ? payslip.totalDevengos - payslip.totalDeducciones
            : null;
        const totalsAgreeWithLines =
          netFromDeclaredTotals !== null && Math.abs(netFromDeclaredTotals - expectedNet) <= TOLERANCE;
        issues.push({
          severity: "warning",
          code: "net-mismatch",
          payslipId: payslip.id,
          message: totalsAgreeWithLines
            ? `Neto: la nómina declara ${money(payslip.netPay)}, pero sus totales dan ${money(netFromDeclaredTotals!)} y las líneas ${money(expectedNet)}. Revisa el ancla de Neto o los totales.`
            : `Neto: la nómina declara ${money(payslip.netPay)} y lo calculado con las líneas es ${money(expectedNet)}. Faltan devengos o deducciones por clasificar.`,
        });
      }
    }

    if (payslip.totalDevengos !== null) {
      const declared = byKind.monetary + byKind.inKind + byKind.exempt;
      if (Math.abs(declared - payslip.totalDevengos) > TOLERANCE) {
        issues.push({
          severity: "warning",
          code: "devengos-mismatch",
          payslipId: payslip.id,
          message: `Total devengos: la nómina declara ${money(payslip.totalDevengos)} y las líneas de devengo suman ${money(declared)}.`,
        });
      }
    }

    if (payslip.totalDeducciones !== null) {
      const declared = byKind.ss + byKind.irpf + byKind.otherDeductions + byKind.inKindDeduction;
      if (Math.abs(declared - payslip.totalDeducciones) > TOLERANCE) {
        issues.push({
          severity: "warning",
          code: "deducciones-mismatch",
          payslipId: payslip.id,
          message: `Total deducciones: la nómina declara ${money(payslip.totalDeducciones)} y las líneas de deducción suman ${money(declared)}.`,
        });
      }
    }

    if (byKind.unknown > 0) {
      issues.push({
        severity: "warning",
        code: "unknown-lines",
        payslipId: payslip.id,
        message: `Hay ${money(byKind.unknown)} en líneas sin clasificar; no se suman a ninguna casilla.`,
      });
    }
  }

  if (exempt > 0) {
    issues.push({
      severity: "info",
      code: "exempt-total",
      message: `Hay ${money(exempt)} en conceptos exentos. No se suman a 0003; comprueba que los límites del año sean correctos.`,
    });
  }

  for (const box of BOX_IDS) totals[box] = round2(totals[box]);

  return {
    totals,
    exempt: round2(exempt),
    employerCost: round2(employerCost),
    intermediateBases: round2(intermediateBases),
    otherDeductions: round2(otherDeductions),
    inKindDeductions: round2(inKindDeductions),
    unknownCount,
    issues,
  };
}
