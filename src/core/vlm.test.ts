import { describe, expect, it } from "vitest";
import { parseVlmExtraction } from "./vlm";

describe("parseVlmExtraction", () => {
  it("parses a fenced JSON response and Spanish-formatted amounts", () => {
    const result = parseVlmExtraction(`\`\`\`json
    {
      "lines": [
        { "section": "devengos", "concept": "SALARIO BASE", "amount": "1.685,60" },
        { "section": "deducciones", "concept": "RETENCION IRPF", "amount": 344.28 }
      ],
      "irpfBase": "2.280,00",
      "netPay": 1774.84,
      "totalDevengos": 2500,
      "totalDeducciones": "725,16"
    }
    \`\`\``);

    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toEqual({
      section: "devengos",
      concept: "SALARIO BASE",
      amount: 1685.6,
    });
    expect(result.irpfBase).toBe(2280);
    expect(result.netPay).toBe(1774.84);
    expect(result.totalDeducciones).toBe(725.16);
  });

  it("treats missing anchors as null", () => {
    const result = parseVlmExtraction(
      JSON.stringify({
        lines: [{ section: "deducciones", concept: "DTO. CONT. COMUNES", amount: 120.04 }],
      }),
    );

    expect(result.irpfBase).toBeNull();
    expect(result.netPay).toBeNull();
    expect(result.totalDevengos).toBeNull();
    expect(result.totalDeducciones).toBeNull();
  });

  it("rejects text without a JSON object", () => {
    expect(() => parseVlmExtraction("No puedo leer esta nómina.")).toThrow(
      "no devolvió un objeto JSON",
    );
  });

  it("rejects an invalid section", () => {
    expect(() =>
      parseVlmExtraction(
        JSON.stringify({
          lines: [{ section: "otros", concept: "SALARIO BASE", amount: 100 }],
        }),
      ),
    ).toThrow("sección no válida");
  });

  it("rejects lines without an amount", () => {
    expect(() =>
      parseVlmExtraction(
        JSON.stringify({
          lines: [{ section: "devengos", concept: "SALARIO BASE", amount: null }],
        }),
      ),
    ).toThrow("no tiene importe");
  });

  it("rejects an empty lines array", () => {
    expect(() => parseVlmExtraction(JSON.stringify({ lines: [] }))).toThrow(
      "no contiene líneas",
    );
  });
});
