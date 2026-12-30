import { describe, expect, it } from "vitest";
import { buildPayslipFromTextLines, extractFooterAnchors, groupIntoLines, type RawTextItem } from "./layout";

const item = (str: string, x: number, y: number, page = 1): RawTextItem => ({
  str,
  x,
  y,
  width: Math.max(20, str.length * 5),
  height: 10,
  page,
});

describe("groupIntoLines", () => {
  it("groups text items by row and keeps separate columns", () => {
    const lines = groupIntoLines([
      item("Salario base", 40, 100),
      item("1.500,00", 200, 100),
      item("DTO. CONT. COMUNES", 320, 100),
      item("150,00", 470, 100),
      item("Plus convenio", 40, 80),
      item("200,00", 200, 80),
    ]);

    expect(lines.map((line) => line.text)).toEqual([
      "Salario base 1.500,00",
      "DTO. CONT. COMUNES 150,00",
      "Plus convenio 200,00",
    ]);
  });

  it("orders pages and rows from top to bottom", () => {
    const lines = groupIntoLines([
      item("abajo", 40, 50),
      item("arriba", 40, 100),
      item("pagina 2", 40, 100, 2),
    ]);

    expect(lines.map((line) => line.text)).toEqual(["arriba", "abajo", "pagina 2"]);
  });

  it("uses a wider row tolerance for OCR coordinates", () => {
    const lines = groupIntoLines(
      [
        item("Salario base", 40, 100),
        item("1.500,00", 200, 92),
      ],
      { rowTolerance: 12 },
    );

    expect(lines.map((line) => line.text)).toEqual(["Salario base 1.500,00"]);
  });
});

describe("extractFooterAnchors", () => {
  it("extracts base and net anchors", () => {
    const anchors = extractFooterAnchors([
      { text: "BASE SUJETA A RETENCIÓN DEL IRPF 1.700,00", page: 1, x: 0, y: 30 },
      { text: "LIQUIDO A PERCIBIR 1.430,00", page: 1, x: 0, y: 10 },
    ]);

    expect(anchors).toEqual({ irpfBase: 1700, netPay: 1430 });
  });

  it("reads an amount on the next line when the label is alone", () => {
    const anchors = extractFooterAnchors([
      { text: "BASE SUJETA A RETENCIÓN DEL IRPF", page: 1, x: 0, y: 30 },
      { text: "1.700,00", page: 1, x: 100, y: 20 },
    ]);

    expect(anchors.irpfBase).toBe(1700);
  });
});

describe("buildPayslipFromTextLines", () => {
  it("builds lines, anchors, month and review count", () => {
    const { payslip, reviewCount } = buildPayslipFromTextLines(
      [
        { text: "Salario base 1.500,00", page: 1, x: 0, y: 100 },
        { text: "Plus convenio 200,00", page: 1, x: 0, y: 90 },
        { text: "DTO. CONT. COMUNES 150,00", page: 1, x: 0, y: 80 },
        { text: "RETENCIÓN IRPF 120,00", page: 1, x: 0, y: 70 },
        { text: "Cobee comida 100,00", page: 1, x: 0, y: 60 },
        { text: "Concepto raro 25,00", page: 1, x: 0, y: 50 },
        { text: "BASE SUJETA A RETENCIÓN DEL IRPF 1.700,00", page: 1, x: 0, y: 40 },
        { text: "LIQUIDO A PERCIBIR 1.430,00", page: 1, x: 0, y: 30 },
      ],
      { fileName: "nomina_enero_2026.pdf", year: 2026 },
    );

    expect(payslip.month).toBe(1);
    expect(payslip.irpfBase).toBe(1700);
    expect(payslip.netPay).toBe(1430);
    expect(payslip.lines).toHaveLength(6);
    expect(payslip.lines.map((line) => line.kind)).toEqual([
      "monetary",
      "monetary",
      "ss_employee",
      "irpf_withholding",
      "exempt",
      "unknown",
    ]);
    expect(reviewCount).toBe(2);
  });

  it("keeps the initial snapshot separate from later edits", () => {
    const { payslip } = buildPayslipFromTextLines(
      [{ text: "Cobee comida 100,00", page: 1, x: 0, y: 100 }],
      { fileName: "nomina.pdf", year: 2026 },
    );
    expect(payslip.initial?.lines[0]?.kind).toBe("exempt");
    payslip.lines[0] = { ...payslip.lines[0], kind: "monetary", source: "user" };
    expect(payslip.lines[0]?.kind).toBe("monetary");
    expect(payslip.initial?.lines[0]?.kind).toBe("exempt");
  });

  it("marks lines with the requested source", () => {
    const { payslip } = buildPayslipFromTextLines(
      [{ text: "Salario base 1.500,00", page: 1, x: 0, y: 100 }],
      { fileName: "escaneada.pdf", year: 2026, source: "ocr" },
    );

    expect(payslip.lines[0]?.source).toBe("ocr");
  });
});
