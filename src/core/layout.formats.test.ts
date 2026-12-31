import { describe, expect, it } from "vitest";
import { aggregate } from "./aggregate";
import { buildPayslipFromRawItems, buildPayslipFromTextLines, type RawTextItem } from "./layout";

const item = (str: string, x: number, y: number, page = 1): RawTextItem => ({
  str,
  x,
  y,
  width: Math.max(20, str.length * 5),
  height: 10,
  page,
});

function headerRows(): RawTextItem[] {
  return [
    item("CONCEPTO", 190, 700),
    item("DEVENGOS", 420, 695),
    item("DEDUCCIONES", 520, 690),
  ];
}

describe("alternative payroll layouts", () => {
  it("reads plural headers and a payroll without in-kind lines", () => {
    const items = [
      ...headerRows(),
      item("SALARIO BASE", 190, 660),
      item("1.500,00", 450, 660),
      item("PLUS CONVENIO", 190, 640),
      item("100,00", 450, 640),
      item("RETENCION IRPF", 190, 620),
      item("200,00", 550, 620),
      item("TOTAL DEVENGO", 420, 600),
      item("TOTAL DEDU.", 520, 600),
      item("1.600,00", 450, 580),
      item("200,00", 550, 580),
      item("LIQUIDO TOTAL A PERCIBIR", 420, 560),
      item("1.400,00", 550, 540),
      item("DETERMINACION DE LAS BASES DE COTIZACION", 20, 520),
    ];

    const result = buildPayslipFromRawItems(items, { fileName: "otro-formato.pdf", year: 2026 });
    expect(result).not.toBeNull();
    const payslip = result!.payslip;

    expect(payslip.parseMode).toBe("table");
    expect(payslip.headerDetected).toBe(true);
    expect(payslip.totalDevengos).toBe(1600);
    expect(payslip.totalDeducciones).toBe(200);
    expect(payslip.netPay).toBe(1400);
    expect(payslip.anchorSources).toMatchObject({
      netPay: "table-totals",
      totalDevengos: "table-totals",
      totalDeducciones: "table-totals",
    });
    expect(payslip.lines.map((line) => [line.concept, line.amount, line.kind])).toEqual([
      ["SALARIO BASE", 1500, "monetary"],
      ["PLUS CONVENIO", 100, "monetary"],
      ["RETENCION IRPF", 200, "irpf_withholding"],
    ]);

    const summary = aggregate([payslip]);
    expect(summary.totals).toEqual({ "0003": 1600, "0004": 0, "0013": 0, "0596": 200 });
    expect(summary.issues.map((issue) => issue.code)).toEqual([]);
  });

  it("drops a net anchor that conflicts with the declared totals instead of blaming missing lines", () => {
    const items = [
      ...headerRows(),
      item("SALARIO BASE", 190, 660),
      item("1.000,00", 450, 660),
      item("DTO. CONT. COMUNES 4,85%", 190, 640),
      item("100,00", 550, 640),
      item("TOTAL DEVENGO", 420, 620),
      item("TOTAL DEDU.", 520, 620),
      item("1.000,00", 450, 600),
      item("100,00", 550, 600),
      item("LIQUIDO TOTAL A PERCIBIR", 420, 580),
      item("950,00", 550, 560),
      item("DETERMINACION DE LAS BASES DE COTIZACION", 20, 540),
    ];

    const result = buildPayslipFromRawItems(items, { fileName: "neto-dudoso.pdf", year: 2026 });
    expect(result).not.toBeNull();
    const payslip = result!.payslip;

    expect(payslip.totalDevengos).toBe(1000);
    expect(payslip.totalDeducciones).toBe(100);
    expect(payslip.netPay).toBeNull();
    expect(payslip.anchorSources?.netPay).toBe("ambiguous");

    const summary = aggregate([payslip]);
    expect(summary.issues.some((issue) => issue.code === "net-mismatch")).toBe(false);
  });

  it("marks text-line fallback as a non-table read", () => {
    const { payslip } = buildPayslipFromTextLines(
      [
        { text: "SALARIO BASE 1.000,00", page: 1, x: 40, y: 100 },
        { text: "RETENCION IRPF 100,00", page: 1, x: 40, y: 80 },
      ],
      { fileName: "lineas.pdf", year: 2026 },
    );

    expect(payslip.parseMode).toBe("lines");
    expect(payslip.headerDetected).toBe(false);
    expect(payslip.anchorSources).toEqual({});
  });
});
