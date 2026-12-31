import { describe, expect, it } from "vitest";
import { aggregate } from "./aggregate";
import type { Payslip, PayslipLine } from "./types";

function line(concept: string, amount: number, kind: PayslipLine["kind"]): PayslipLine {
  return { id: concept, concept, amount, kind, confidence: 1, source: "manual" };
}

function payslip(lines: PayslipLine[], overrides: Partial<Payslip> = {}): Payslip {
  return {
    id: "p1",
    label: "Enero",
    month: 1,
    year: 2026,
    provider: "",
    sourceFile: null,
    lines,
    irpfBase: null,
    netPay: null,
    totalDevengos: null,
    totalDeducciones: null,
    ...overrides,
  };
}

describe("aggregate", () => {
  it("sums each box and ignores non-box kinds", () => {
    const result = aggregate([
      payslip(
        [
          line("Salario base", 1500, "monetary"),
          line("Plus convenio", 200, "monetary"),
          line("Especie", 50, "in_kind"),
          line("DTO. CONT. COMUNES", 150, "ss_employee"),
          line("RETENCIÓN IRPF", 120, "irpf_withholding"),
          line("Cobee comida", 100, "exempt"),
          line("AT y EP", 200, "employer_cost"),
        ],
        { irpfBase: 1750, netPay: 1430 },
      ),
    ]);

    expect(result.totals).toEqual({ "0003": 1700, "0004": 50, "0013": 150, "0596": 120 });
    expect(result.exempt).toBe(100);
    expect(result.employerCost).toBe(200);
    expect(result.issues.some((issue) => issue.code === "base-mismatch")).toBe(false);
  });

  it("warns when the IRPF base or the net does not match", () => {
    const result = aggregate([
      payslip(
        [
          line("Salario base", 1500, "monetary"),
          line("DTO. CONT. COMUNES", 150, "ss_employee"),
          line("RETENCIÓN IRPF", 120, "irpf_withholding"),
        ],
        { irpfBase: 1600, netPay: 1300 },
      ),
    ]);

    expect(result.issues.map((issue) => issue.code)).toContain("base-mismatch");
    expect(result.issues.map((issue) => issue.code)).toContain("net-mismatch");
  });

  it("blames the net anchor when declared totals agree with the lines", () => {
    const result = aggregate([
      payslip(
        [
          line("Salario base", 1500, "monetary"),
          line("DTO. CONT. COMUNES", 150, "ss_employee"),
          line("RETENCIÓN IRPF", 120, "irpf_withholding"),
        ],
        { netPay: 1300, totalDevengos: 1500, totalDeducciones: 270 },
      ),
    ]);

    const issue = result.issues.find((candidate) => candidate.code === "net-mismatch");
    expect(issue?.message).toContain("Revisa el ancla de Neto");
  });

  it("warns about unknown lines and reports exempt amounts", () => {
    const result = aggregate([
      payslip([line("Concepto raro", 25, "unknown"), line("Dietas", 100, "exempt")]),
    ]);

    expect(result.unknownCount).toBe(1);
    expect(result.issues.some((issue) => issue.code === "unknown-lines")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "exempt-total")).toBe(true);
  });

  it("sums several payslips", () => {
    const result = aggregate([
      payslip([line("Salario base", 1500, "monetary")], { id: "p1" }),
      payslip([line("Salario base", 1600, "monetary")], { id: "p2" }),
    ]);

    expect(result.totals["0003"]).toBe(3100);
  });

  it("reconciles in-kind pay, its deduction and both declared totals", () => {
    const result = aggregate([
      payslip(
        [
          line("Salario base", 2280, "monetary"),
          line("PRODUCTO EN ESPECIE 2", 220, "in_kind"),
          line("DTO. CONT. COMUNES", 120.04, "ss_employee"),
          line("DESEMPLEO", 40.84, "ss_employee"),
          line("RETENCION IRPF", 344.28, "irpf_withholding"),
          line("PRODUCTO EN ESPECIE", 220, "in_kind_deduction"),
        ],
        { irpfBase: 2280, totalDevengos: 2500, totalDeducciones: 725.16, netPay: 1774.84 },
      ),
    ]);

    expect(result.totals).toEqual({ "0003": 2280, "0004": 220, "0013": 160.88, "0596": 344.28 });
    expect(result.inKindDeductions).toBe(220);
    expect(result.otherDeductions).toBe(0);
    expect(result.issues.map((issue) => issue.code)).toEqual([]);
  });
});
