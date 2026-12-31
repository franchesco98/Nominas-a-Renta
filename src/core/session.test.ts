import { describe, expect, it } from "vitest";
import { parseSession, serializeSession } from "./session";
import type { Session } from "./types";

const session: Session = {
  version: 1,
  year: 2026,
  payslips: [
    {
      id: "p1",
      label: "Enero",
      month: 1,
      year: 2026,
      provider: "Ejemplo",
      sourceFile: "enero.pdf",
      parseMode: "table",
      headerDetected: true,
      anchorSources: { irpfBase: "table-label", netPay: "table-totals" },
      irpfBase: 1700,
      netPay: 1430,
      totalDevengos: null,
      totalDeducciones: null,
      lines: [
        { id: "l1", concept: "Salario base", amount: 1500, kind: "monetary", confidence: 0.9, source: "pdf" },
      ],
    },
  ],
};

describe("session", () => {
  it("round-trips a valid session", () => {
    expect(parseSession(serializeSession(session))).toEqual(session);
  });

  it("round-trips the initial snapshot", () => {
    const withInitial: Session = {
      ...session,
      payslips: [
        {
          ...session.payslips[0],
          initial: {
            lines: session.payslips[0].lines.map((line) => ({ ...line })),
            irpfBase: 1700,
            netPay: 1430,
            totalDevengos: 1700,
            totalDeducciones: 270,
          },
        },
      ],
    };
    expect(parseSession(serializeSession(withInitial))).toEqual(withInitial);
  });

  it("round-trips a line marked for diagnostic redaction", () => {
    const redacted: Session = {
      ...session,
      payslips: [
        {
          ...session.payslips[0],
          lines: [{ ...session.payslips[0].lines[0], redacted: true }],
        },
      ],
    };
    expect(parseSession(serializeSession(redacted))).toEqual(redacted);
  });

  it("rejects a different version", () => {
    expect(() => parseSession(JSON.stringify({ version: 2, year: 2026, payslips: [] }))).toThrow(
      "Versión de sesión no soportada",
    );
  });

  it("rejects a line with an unknown category", () => {
    const broken = {
      ...session,
      payslips: [
        {
          ...session.payslips[0],
          lines: [{ ...session.payslips[0].lines[0], kind: "invented" }],
        },
      ],
    };
    expect(() => parseSession(JSON.stringify(broken))).toThrow("Categoría inválida");
  });

  it("rejects invalid JSON", () => {
    expect(() => parseSession("{no")).toThrow("JSON válido");
  });
});
