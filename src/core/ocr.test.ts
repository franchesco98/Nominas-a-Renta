import { describe, expect, it } from "vitest";
import { ocrWordsToLines } from "./ocr";

const word = (text: string, x0: number, y0: number, x1: number, y1: number) => ({
  text,
  x0,
  y0,
  x1,
  y1,
  page: 1,
  pageHeight: 1000,
});

describe("ocrWordsToLines", () => {
  it("reconstructs rows and separates two columns from OCR coordinates", () => {
    const lines = ocrWordsToLines([
      word("Salario", 40, 100, 100, 120),
      word("base", 105, 100, 145, 120),
      word("1.500,00", 300, 101, 380, 121),
      word("DTO.", 440, 100, 480, 120),
      word("CONT.", 485, 100, 530, 120),
      word("COMUNES", 535, 100, 610, 120),
      word("150,00", 700, 101, 760, 121),
    ]);

    expect(lines.map((line) => line.text)).toEqual(["Salario base 1.500,00", "DTO. CONT. COMUNES 150,00"]);
  });

  it("orders rows from top to bottom", () => {
    const lines = ocrWordsToLines([
      word("inferior", 40, 300, 100, 320),
      word("superior", 40, 100, 100, 120),
    ]);

    expect(lines.map((line) => line.text)).toEqual(["superior", "inferior"]);
  });
});
