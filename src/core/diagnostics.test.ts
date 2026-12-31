import { describe, expect, it } from "vitest";
import { aggregate } from "./aggregate";
import { anonymizeText, buildDiagnosticReport } from "./diagnostics";
import type { Payslip, Session } from "./types";

const basePayslip: Payslip = {
  id: "p1",
  label: "Enero",
  month: 1,
  year: 2026,
  provider: "Empresa X",
  sourceFile: "javier.pdf",
  parseMode: "table",
  headerDetected: true,
  anchorSources: { netPay: "table-totals" },
  irpfBase: 1600,
  netPay: 1400,
  totalDevengos: 2500,
  totalDeducciones: 725.16,
  initial: {
    irpfBase: 1500,
    netPay: 1400,
    totalDevengos: 2500,
    totalDeducciones: 725.16,
    lines: [
      { id: "l1", concept: "Cobee comida", amount: 100, kind: "exempt", confidence: 0.9, source: "pdf" },
      { id: "l2", concept: "Salario base", amount: 1500, kind: "monetary", confidence: 1, source: "pdf" },
    ],
  },
  lines: [
    { id: "l1", concept: "Cobee comida", amount: 100, kind: "monetary", confidence: 0.9, source: "user" },
    { id: "l3", concept: "Plus transporte", amount: 50, kind: "exempt", confidence: 1, source: "manual" },
  ],
};

describe("diagnostics", () => {
  it("records initial detection, current lines and changes without identifying fields", () => {
    const session: Session = { version: 1, year: 2026, payslips: [basePayslip] };
    const report = buildDiagnosticReport(session, aggregate(session.payslips));
    const payslip = report.payslips[0];

    expect(payslip.reference).toBe("nomina-1");
    expect(payslip.parseMode).toBe("table");
    expect(payslip.headerDetected).toBe(true);
    expect(payslip.anchorSources).toEqual({ netPay: "table-totals" });
    expect(payslip.initial?.lines.map((line) => line.ref)).toEqual(["L1", "L2"]);
    expect(payslip.current.lines.map((line) => line.ref)).toEqual(["L1", "N1"]);
    expect(payslip.changes).toEqual([
      { line: "L1", change: "kind", before: "exempt", after: "monetary" },
      { line: "L2", change: "removed", before: { concept: "Salario base", amount: 1500, kind: "monetary" } },
      { line: "N1", change: "added", after: { concept: "Plus transporte", amount: 50, kind: "exempt" } },
    ]);
    expect(payslip.anchorChanges).toEqual([{ field: "irpfBase", before: 1500, after: 1600 }]);

    const json = JSON.stringify(report);
    expect(json).not.toContain("Empresa X");
    expect(json).not.toContain("javier.pdf");
    expect(json).not.toContain("Enero");
    expect(json).not.toContain('"id"');
    expect(json).not.toContain("l1");
  });

  it("redacts common identifiers in concepts and messages", () => {
    expect(anonymizeText("Contacto javier@example.com DNI 12345678Z")).toBe(
      "Contacto [correo] DNI [DNI/NIE]",
    );
    expect(anonymizeText("IBAN ES91 2100 0418 4502 0005 1332")).toContain("[IBAN]");
    expect(anonymizeText("Teléfono 612345678")).toContain("[teléfono]");
  });

  it("redacts only the lines marked by the user in initial, current and changes", () => {
    const payslip: Payslip = {
      ...basePayslip,
      lines: basePayslip.lines.map((line) => (line.id === "l1" ? { ...line, redacted: true } : line)),
    };
    const session: Session = { version: 1, year: 2026, payslips: [payslip] };
    const report = buildDiagnosticReport(session, aggregate(session.payslips));
    const result = report.payslips[0];

    expect(result.initial?.lines[0].concept).toBe("[concepto anonimizado]");
    expect(result.current.lines[0].concept).toBe("[concepto anonimizado]");
    expect(result.current.lines[0].redacted).toBe(true);
    expect(result.current.lines[1].concept).toBe("Plus transporte");
    expect(result.changes.some((change) => change.line === "L1" && change.change === "concept")).toBe(false);

    const json = JSON.stringify(report);
    expect(json).not.toContain("Cobee comida");
    expect(json).toContain("Plus transporte");
  });

  it("handles sessions without an initial snapshot", () => {
    const legacy: Payslip = {
      ...basePayslip,
      initial: undefined,
    };
    const session: Session = { version: 1, year: 2026, payslips: [legacy] };
    const report = buildDiagnosticReport(session, aggregate(session.payslips));

    expect(report.payslips[0].initialCaptured).toBe(false);
    expect(report.payslips[0].initial).toBeNull();
    expect(report.payslips[0].changes).toEqual([]);
    expect(report.payslips[0].anchorChanges).toEqual([]);
  });
});
