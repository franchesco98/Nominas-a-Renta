import { normalizeConcept } from "./text";
import type { LineKind } from "./types";

export type PayrollSection = "devengos" | "deducciones" | "unknown";

export interface ClassifierInput {
  concept: string;
  section?: PayrollSection;
  provider?: string;
}

export interface Classification {
  kind: LineKind;
  confidence: number;
  reason: string;
}

export interface Classifier {
  classify(input: ClassifierInput): Classification;
}

interface Rule {
  kind: LineKind;
  pattern: RegExp;
  confidence: number;
  reason: string;
  sections?: PayrollSection[];
}

const RULES: Rule[] = [
  {
    kind: "ignore",
    pattern: /\b(total devengos|total deducciones|liquido a percibir|liquido|neto a percibir|neto|firma|trabajador|trabajadora|dni|nif|ccc|iban|periodo de liquidacion|fecha|pagina|antiguedad en la empresa)\b/,
    confidence: 0.95,
    reason: "Texto de cabecera, total o identificación",
  },
  {
    kind: "ignore",
    pattern: /\b(nomina|recibo) (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b|^nomina$|^recibo$/,
    confidence: 0.95,
    reason: "Cabecera de la nómina",
  },
  {
    kind: "ignore",
    pattern: /\b(total|suma|resumen)\b/,
    confidence: 0.8,
    reason: "Línea de total",
  },
  {
    kind: "intermediate_base",
    pattern: /\b(base sujeta|base de cotizacion|base contingencias|base imponible|base irpf|importe prorrata)\b/,
    confidence: 0.9,
    reason: "Base intermedia de la nómina",
  },
  {
    kind: "irpf_withholding",
    pattern: /\b(retencion irpf|retencion a cuenta|irpf)\b/,
    confidence: 0.92,
    reason: "Retención de IRPF",
  },
  {
    kind: "irpf_withholding",
    pattern: /\b(retencion|retenciones)\b/,
    confidence: 0.65,
    reason: "Retención; confirmar que es IRPF",
  },
  {
    kind: "employer_cost",
    pattern: /\b(at y ep|at ep|accidentes de trabajo|fogasa|bonificacion|bonificaciones|reduccion|reducciones|coste empresa)\b/,
    confidence: 0.92,
    reason: "Coste de la empresa, no deducción del trabajador",
  },
  {
    kind: "ss_employee",
    pattern: /\b(dto cont comunes|dto contingencias comunes|contingencias comunes|desempleo|formacion profesional|solidaridad|cuota obrera|dto base accidente)\b/,
    confidence: 0.9,
    reason: "Cotización del trabajador",
  },
  {
    kind: "ss_employee",
    pattern: /\b(mei|horas extra)\b/,
    confidence: 0.72,
    reason: "Cotización del trabajador; revisar si el concepto es devengo o descuento",
    sections: ["deducciones"],
  },
  {
    kind: "ss_employee",
    pattern: /\b(f p|fp)\b/,
    confidence: 0.7,
    reason: "Formación profesional",
    sections: ["deducciones"],
  },
  {
    kind: "in_kind_deduction",
    pattern: /\b(en especie|producto en especie|retribucion en especie|salario en especie)\b/,
    confidence: 0.9,
    reason: "Contrapartida en deducciones de retribución en especie; no suma a 0004",
    sections: ["deducciones"],
  },
  {
    kind: "in_kind",
    pattern: /\b(en especie|producto en especie|retribucion en especie|salario en especie)\b/,
    confidence: 0.95,
    reason: "Retribución en especie",
  },
  {
    kind: "in_kind",
    pattern: /\b(seguro medico|seguro de salud|coche de empresa|vivienda|stock options|participaciones)\b/,
    confidence: 0.58,
    reason: "Beneficio en especie; puede tener parte exenta, revisar",
  },
  {
    kind: "exempt",
    pattern: /\b(dieta|dietas|gastos de desplazamiento|gastos de viaje|transporte publico|tarjeta transporte|cheque guarderia|guarderia|cobee|vales comida|tarjeta comida|comedor)\b/,
    confidence: 0.62,
    reason: "Concepto potencialmente exento; revisar límite y justificación",
  },
  {
    kind: "exempt",
    pattern: /\b(plus transporte|plus distancia)\b/,
    confidence: 0.5,
    reason: "Plus de transporte: puede ser exento o dinerario según cómo se pague; revisar",
  },
  {
    kind: "other_deduction",
    pattern: /\b(cuota sindical|sindicato|anticipo|plan de pensiones|seguro de vida|prestamo|descuento)\b/,
    confidence: 0.72,
    reason: "Deducción no incluida en las casillas de Renta WEB",
  },
  {
    kind: "monetary",
    pattern: /\b(salario base|sueldo base|salario|sueldo|antiguedad|plus convenio|plus|complemento|prorrata pagas extra|prorrata pagas|pagas extra|paga extra|teletrabajo|incentivo|incentivos|comision|comisiones|bonus|variable|mejora voluntaria)\b/,
    confidence: 0.88,
    reason: "Retribución dineraria",
  },
  {
    kind: "monetary",
    pattern: /\b(horas extra|horas extraordinarias)\b/,
    confidence: 0.8,
    reason: "Retribución dineraria por horas extra",
    sections: ["devengos", "unknown"],
  },
];

const SECTION_BY_PREFIX = /^(dto|deduccion|descuento)\b/;

export class RuleClassifier implements Classifier {
  private readonly rules: Rule[];

  constructor(rules: Rule[] = RULES) {
    this.rules = rules;
  }

  classify(input: ClassifierInput): Classification {
    const normalized = normalizeConcept(input.concept);
    if (!normalized) {
      return { kind: "unknown", confidence: 0, reason: "Concepto vacío" };
    }

    const section = input.section ?? (SECTION_BY_PREFIX.test(normalized) ? "deducciones" : "unknown");

    for (const rule of this.rules) {
      if (rule.sections && !rule.sections.includes(section)) continue;
      if (!rule.pattern.test(normalized)) continue;

      return {
        kind: rule.kind,
        confidence: rule.confidence,
        reason: rule.reason,
      };
    }

    return { kind: "unknown", confidence: 0, reason: "Sin regla para este concepto" };
  }
}

export const defaultClassifier: Classifier = new RuleClassifier();
