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
});
