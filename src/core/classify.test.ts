import { describe, expect, it } from "vitest";
import { defaultClassifier, RuleClassifier } from "./classify";

const classify = (concept: string, section?: "devengos" | "deducciones" | "unknown") =>
  defaultClassifier.classify({ concept, section });

describe("RuleClassifier", () => {
  it.each([
    ["Salario base", "monetary"],
    ["Plus convenio", "monetary"],
    ["Prorrata pagas extra", "monetary"],
    ["Retribución en especie", "in_kind"],
    ["Coche de empresa", "in_kind"],
    ["Cobee comida", "exempt"],
    ["Dietas", "exempt"],
    ["DTO. CONT. COMUNES", "ss_employee"],
    ["Desempleo", "ss_employee"],
    ["Formación profesional", "ss_employee"],
    ["RETENCIÓN IRPF", "irpf_withholding"],
    ["AT y EP", "employer_cost"],
    ["FOGASA", "employer_cost"],
    ["Base sujeta a retención del IRPF", "intermediate_base"],
    ["Cuota sindical", "other_deduction"],
    ["Total devengos", "ignore"],
    ["Líquido a percibir", "ignore"],
    ["Nómina Enero", "ignore"],
  ])("classifies %s as %s", (concept, kind) => {
    expect(classify(concept).kind).toBe(kind);
  });

  it("uses the section to disambiguate horas extra", () => {
    expect(classify("Horas extra", "devengos").kind).toBe("monetary");
    expect(classify("Horas extra", "deducciones").kind).toBe("ss_employee");
  });

  it("uses the section to separate in-kind pay from its deduction counterpart", () => {
    expect(classify("PRODUCTO EN ESPECIE 2", "devengos").kind).toBe("in_kind");
    expect(classify("PRODUCTO EN ESPECIE", "deducciones").kind).toBe("in_kind_deduction");
  });

  it("does not silently classify unknown concepts", () => {
    expect(classify("Concepto raro ZZZ").kind).toBe("unknown");
    expect(classify("Concepto raro ZZZ").confidence).toBe(0);
  });

  it("lets a custom rule set replace the defaults", () => {
    const classifier = new RuleClassifier([
      {
        kind: "exempt",
        pattern: /\bguarderia\b/,
        confidence: 0.9,
        reason: "Test",
      },
    ]);
    expect(classifier.classify({ concept: "Guardería" }).kind).toBe("exempt");
    expect(classifier.classify({ concept: "Salario base" }).kind).toBe("unknown");
  });
});
