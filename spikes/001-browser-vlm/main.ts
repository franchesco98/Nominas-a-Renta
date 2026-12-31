import { aggregate } from "../../src/core/aggregate";
import { defaultClassifier } from "../../src/core/classify";
import { BOX_IDS, KIND_LABELS, KIND_TO_BOX, type BoxId } from "../../src/core/types";
import { type VlmExtraction } from "../../src/core/vlm";
import {
  extractFirstPageWithVlm,
  loadVlmRuntime,
  type VlmProgress,
  type VlmRuntime,
} from "../../src/lib/vlm";
import { formatEuro } from "../../src/ui/format";

const modelId = "onnx-community/Qwen3-VL-2B-Instruct-ONNX";
let runtime: VlmRuntime | null = null;
let busy = false;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Falta el elemento #${id}`);
  return element as T;
}

const pdfInput = byId<HTMLInputElement>("pdf");
const passwordInput = byId<HTMLInputElement>("password");
const analyzeButton = byId<HTMLButtonElement>("analyze");
const demoButton = byId<HTMLButtonElement>("demo");
const clearButton = byId<HTMLButtonElement>("clear");
const statusElement = byId<HTMLParagraphElement>("status");
const resultPanel = byId<HTMLElement>("result-panel");
const comparePanel = byId<HTMLElement>("compare-panel");
const vlmSummary = byId<HTMLElement>("vlm-summary");
const vlmJson = byId<HTMLElement>("vlm-json");
const vlmRaw = byId<HTMLElement>("vlm-raw");
const compareSummary = byId<HTMLElement>("compare-summary");

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function setBusy(next: boolean): void {
  busy = next;
  analyzeButton.disabled = next;
  demoButton.disabled = next;
  clearButton.disabled = next;
  pdfInput.disabled = next;
  passwordInput.disabled = next;
}

function setStatus(message: string, isError = false): void {
  statusElement.textContent = message;
  statusElement.classList.toggle("error", isError);
}

function describeProgress(progress: VlmProgress): string {
  const percent =
    typeof progress.progress === "number" ? ` ${Math.round(progress.progress)}%` : "";
  const file = progress.file ? ` · ${progress.file}` : "";
  return `${progress.status}${percent}${file}`;
}

interface VlmSummary {
  rows: Array<{
    concept: string;
    section: string;
    amount: number;
    kind: string;
    box: string;
  }>;
  totals: Record<BoxId, number>;
}

function summarize(extraction: VlmExtraction): VlmSummary {
  const totals = Object.fromEntries(BOX_IDS.map((box) => [box, 0])) as Record<BoxId, number>;
  const rows = extraction.lines.map((line) => {
    const classification = defaultClassifier.classify({
      concept: line.concept,
      section: line.section,
    });
    const box = KIND_TO_BOX[classification.kind];
    if (box) totals[box] = Math.round((totals[box] + line.amount) * 100) / 100;
    return {
      concept: line.concept,
      section: line.section,
      amount: line.amount,
      kind: KIND_LABELS[classification.kind],
      box: box ?? "—",
    };
  });
  return { rows, totals };
}

function anchorLine(label: string, value: number | null): string {
  return `<li>${escapeHtml(label)}: <strong>${value === null ? "—" : formatEuro(value)}</strong></li>`;
}

function renderVlmResult(extraction: VlmExtraction, raw: string): void {
  const summary = summarize(extraction);
  const tableRows = summary.rows
    .map(
      (row) => `<tr>
        <td>${escapeHtml(row.concept)}</td>
        <td>${escapeHtml(row.section)}</td>
        <td>${formatEuro(row.amount)}</td>
        <td>${escapeHtml(row.kind)}</td>
        <td>${escapeHtml(row.box)}</td>
      </tr>`,
    )
    .join("");
  const totals = BOX_IDS.map(
    (box) => `<tr><td>${box}</td><td>${formatEuro(summary.totals[box])}</td></tr>`,
  ).join("");

  vlmSummary.innerHTML = `
    <table>
      <thead><tr><th>Concepto</th><th>Sección</th><th>Importe</th><th>Tipo (reglas)</th><th>Casilla</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
    <h4>Sumas por casilla (reglas)</h4>
    <table><tbody>${totals}</tbody></table>
    <h4>Anclas devueltas por el modelo</h4>
    <ul>
      ${anchorLine("Base sujeta a retención", extraction.irpfBase)}
      ${anchorLine("Neto", extraction.netPay)}
      ${anchorLine("Total devengos", extraction.totalDevengos)}
      ${anchorLine("Total deducciones", extraction.totalDeducciones)}
    </ul>
  `;
  vlmJson.textContent = JSON.stringify(extraction, null, 2);
  vlmRaw.textContent = raw;
  resultPanel.hidden = false;
}

async function compareWithCurrentParser(file: File, password?: string): Promise<void> {
  try {
    const { importPayslipFromPdf } = await import("../../src/lib/pdf");
    const imported = await importPayslipFromPdf(file, new Date().getFullYear(), password);
    if (!imported.payslip) {
      compareSummary.innerHTML = `<p class="muted">El parser actual no construyó una nómina (${escapeHtml(
        imported.needsOcr ? "necesita OCR" : "sin resultado",
      )}).</p>`;
      comparePanel.hidden = false;
      return;
    }

    const aggregated = aggregate([imported.payslip]);
    const rows = imported.payslip.lines
      .map(
        (line) => `<tr>
          <td>${escapeHtml(line.concept)}</td>
          <td>${formatEuro(line.amount)}</td>
          <td>${escapeHtml(KIND_LABELS[line.kind])}</td>
          <td>${KIND_TO_BOX[line.kind] ?? "—"}</td>
        </tr>`,
      )
      .join("");
    const totals = BOX_IDS.map(
      (box) => `<tr><td>${box}</td><td>${formatEuro(aggregated.totals[box])}</td></tr>`,
    ).join("");
    const issues = aggregated.issues.length
      ? `<ul>${aggregated.issues.map((issue) => `<li>${escapeHtml(issue.message)}</li>`).join("")}</ul>`
      : "<p class=\"muted\">Sin avisos.</p>";

    compareSummary.innerHTML = `
      <p class="muted">Modo: ${escapeHtml(imported.payslip.parseMode ?? "desconocido")} · ${imported.payslip.lines.length} línea(s).</p>
      <table>
        <thead><tr><th>Concepto</th><th>Importe</th><th>Tipo</th><th>Casilla</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <h4>Sumas por casilla del parser actual</h4>
      <table><tbody>${totals}</tbody></table>
      <h4>Avisos del parser actual</h4>
      ${issues}
    `;
    comparePanel.hidden = false;
  } catch (error) {
    compareSummary.innerHTML = `<p class="error">No se pudo ejecutar el parser actual: ${escapeHtml(
      error instanceof Error ? error.message : "error desconocido",
    )}</p>`;
    comparePanel.hidden = false;
  }
}

async function analyze(): Promise<void> {
  if (busy) return;
  const file = pdfInput.files?.[0];
  if (!file) {
    setStatus("Elige primero una nómina en PDF.", true);
    return;
  }

  setBusy(true);
  resultPanel.hidden = true;
  comparePanel.hidden = true;
  setStatus("Cargando Qwen3-VL-2B-Instruct (la primera vez descarga el modelo y puede tardar)...");

  try {
    if (!runtime) {
      runtime = await loadVlmRuntime((progress) => setStatus(`Modelo: ${describeProgress(progress)}`));
    }
    setStatus("Modelo cargado. Renderizando la primera página y leyendo...");
    const result = await extractFirstPageWithVlm(
      runtime,
      file,
      passwordInput.value || undefined,
    );
    renderVlmResult(result.extraction, result.raw);
    setStatus(
      `Leído: ${result.extraction.lines.length} línea(s). Revisa el JSON y compara con el parser actual.`,
    );
    await compareWithCurrentParser(file, passwordInput.value || undefined);
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : "Error desconocido al analizar.";
    if (/device.*lost|mapAsync|OrtRun/i.test(message)) {
      setStatus(
        "La GPU ha perdido el contexto durante la inferencia (device lost). Suele pasar por falta de memoria gráfica o por un prefill demasiado grande. Cierra otras pestañas con GPU, usa Chrome/Edge con aceleración por hardware y vuelve a probar; si persiste, el siguiente paso es Qwen3-VL-0.8B o PaddleOCR-VL.",
        true,
      );
    } else {
      setStatus(message, true);
    }
  } finally {
    setBusy(false);
  }
}

const DEMO_EXTRACTION: VlmExtraction = {
  lines: [
    { section: "devengos", concept: "SALARIO BASE", amount: 1685.6 },
    { section: "devengos", concept: "ANTIGÜEDAD", amount: 101.92 },
    { section: "devengos", concept: "PLUS CONVENIO", amount: 151.09 },
    { section: "devengos", concept: "PRORRATA PAGAS EXTRA", amount: 316.39 },
    { section: "devengos", concept: "PRODUCTO EN ESPECIE 2", amount: 220 },
    { section: "devengos", concept: "TELETRABAJO", amount: 25 },
    { section: "deducciones", concept: "PRODUCTO EN ESPECIE", amount: 220 },
    { section: "deducciones", concept: "DTO. CONT. COMUNES 4,85%", amount: 120.04 },
    { section: "deducciones", concept: "DTO.BASE ACCIDENTE 1,65%", amount: 40.84 },
    { section: "deducciones", concept: "RETENCION IRPF", amount: 344.28 },
  ],
  irpfBase: 2280,
  netPay: 1774.84,
  totalDevengos: 2500,
  totalDeducciones: 725.16,
};

analyzeButton.addEventListener("click", () => {
  void analyze();
});

demoButton.addEventListener("click", () => {
  resultPanel.hidden = true;
  comparePanel.hidden = true;
  renderVlmResult(DEMO_EXTRACTION, "Ejemplo local; no viene del modelo.");
  setStatus("Ejemplo cargado. Esto solo valida el esquema y el mapeo de reglas, no la inferencia.");
});

clearButton.addEventListener("click", () => {
  pdfInput.value = "";
  passwordInput.value = "";
  resultPanel.hidden = true;
  comparePanel.hidden = true;
  vlmSummary.innerHTML = "";
  vlmJson.textContent = "";
  vlmRaw.textContent = "";
  compareSummary.innerHTML = "";
  setStatus("");
});

// Keep the model id visible in the page for the person testing the spike.
document.title = `${document.title} · ${modelId}`;
