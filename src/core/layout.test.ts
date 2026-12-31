import { describe, expect, it } from "vitest";
import { buildPayslipFromRawItems, buildPayslipFromTextLines, extractFooterAnchors, groupIntoLines, type RawTextItem } from "./layout";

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

    expect(anchors).toEqual({ irpfBase: 1700, netPay: 1430, totalDevengos: null, totalDeducciones: null });
  });

  it("reads an amount on the next line when the label is alone", () => {
    const anchors = extractFooterAnchors([
      { text: "BASE SUJETA A RETENCIÓN DEL IRPF", page: 1, x: 0, y: 30 },
      { text: "1.700,00", page: 1, x: 100, y: 20 },
    ]);

    expect(anchors.irpfBase).toBe(1700);
  });
});

describe("buildPayslipFromRawItems", () => {
  const item = (str: string, x: number, y: number, width = 20): RawTextItem => ({
    str,
    x,
    y,
    width,
    height: 10,
    page: 1,
  });

  it("uses the main table columns for section and totals", () => {
    const items: RawTextItem[] = [
      item("CUANTIA", 20, 700),
      item("PRECIO", 80, 700),
      item("1", 150, 700),
      item("CONCEPTO", 250, 700),
      item("DEVENGO", 430, 695),
      item("DEDUCCIONES", 530, 690),

      item("30,00", 20, 680),
      item("56,1867", 80, 680),
      item("1", 150, 680),
      item("SALARIO BASE", 190, 680),
      item("1.685,60", 450, 680),

      item("30,00", 20, 660),
      item("7,3333", 80, 660),
      item("1", 150, 660),
      item("PRODUCTO EN ESPECIE 2", 190, 660),
      item("220,00", 450, 660),

      item("30,00", 20, 640),
      item("0,8333", 80, 640),
      item("2", 150, 640),
      item("TELETRABAJO", 190, 640),
      item("25,00", 450, 640),

      item("30,00", 20, 620),
      item("7,3333", 80, 620),
      item("2", 150, 620),
      item("PRODUCTO EN ESPECIE", 190, 620),
      item("220,00", 550, 620),

      item("2", 150, 600),
      item("DTO. CONT. COMUNES 4,85%", 190, 600),
      item("120,04", 550, 600),

      item("2", 150, 580),
      item("RETENCION IRPF 15,10%", 190, 580),
      item("344,28", 550, 580),

      item("TOTAL DEVENGO", 420, 560),
      item("TOTAL DEDU.", 520, 560),
      item("2.500,00", 450, 540),
      item("725,16", 550, 540),

      item("LIQUIDO", 420, 520),
      item("TOTAL A PERCIBIR", 460, 520),
      item("2.475,00", 435, 500),
      item("1.774,84", 550, 500),

      item("DETERMINACION DE LAS BASES DE COTIZACION", 20, 480),
      item("CONTINGENCIAS COMUNES", 20, 460),
      item("2.475,00", 450, 460),
    ];

    const result = buildPayslipFromRawItems(items, { fileName: "abril.pdf", year: 2026 });
    expect(result).not.toBeNull();
    const payslip = result!.payslip;

    expect(payslip.lines.map((line) => [line.concept, line.amount, line.kind])).toEqual([
      ["SALARIO BASE", 1685.6, "monetary"],
      ["PRODUCTO EN ESPECIE 2", 220, "in_kind"],
      ["TELETRABAJO", 25, "monetary"],
      ["PRODUCTO EN ESPECIE", 220, "in_kind_deduction"],
      ["DTO. CONT. COMUNES 4,85%", 120.04, "ss_employee"],
      ["RETENCION IRPF 15,10%", 344.28, "irpf_withholding"],
    ]);
    expect(payslip.totalDevengos).toBe(2500);
    expect(payslip.totalDeducciones).toBe(725.16);
    expect(payslip.netPay).toBe(1774.84);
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
