import { describe, expect, it } from "vitest";
import { detectMonth, isLikelyUsefulText, normalizeConcept, parseAmount, parseTrailingAmount } from "./text";

describe("parseAmount", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["1234,56", 1234.56],
    ["1,234.56", 1234.56],
    ["1.234", 1234],
    ["0,05", 0.05],
    ["-123,45", -123.45],
    ["(123,45)", -123.45],
    ["1.234,56 €", 1234.56],
    ["200,00 EUR", 200],
  ])("parses %s", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it("rejects non monetary text", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("salario")).toBeNull();
    expect(parseAmount("12,3,4")).toBeNull();
  });
});

describe("parseTrailingAmount", () => {
  it("splits the concept from the amount", () => {
    expect(parseTrailingAmount("Salario base 1.500,00")).toEqual({ concept: "Salario base", amount: 1500 });
    expect(parseTrailingAmount("Plus convenio 200,00 €")).toEqual({ concept: "Plus convenio", amount: 200 });
  });

  it("returns null without a trailing amount", () => {
    expect(parseTrailingAmount("sin importe")).toBeNull();
    expect(parseTrailingAmount("1.500,00")).toBeNull();
  });
});

describe("text helpers", () => {
  it("normalizes accents and punctuation", () => {
    expect(normalizeConcept("Retención IRPF (a cuenta)")).toBe("retencion irpf a cuenta");
  });

  it("detects Spanish month names", () => {
    expect(detectMonth("Nómina Enero 2026")).toBe(1);
    expect(detectMonth("recibo diciembre")).toBe(12);
    expect(detectMonth("recibo 2026-01")).toBeNull();
  });

  it("flags image-only or corrupt text", () => {
    expect(isLikelyUsefulText("1.500,00 200,00 150,00 120,00")).toBe(true);
    expect(isLikelyUsefulText("(cid:12)(cid:34)")).toBe(false);
    expect(isLikelyUsefulText("")).toBe(false);
  });
});
