import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { aggregate } from "./core/aggregate";
import { buildDiagnosticReport } from "./core/diagnostics";
import { PdfPasswordError, rememberPassword, type PdfPasswordFailure } from "./core/password";
import { parseSession, serializeSession } from "./core/session";
import { parseAmount } from "./core/text";
import {
  ANCHOR_FIELDS,
  BOX_HELP,
  BOX_IDS,
  BOX_LABELS,
  KIND_LABELS,
  KIND_TO_BOX,
  LINE_KINDS,
  emptyPayslip,
  emptySession,
  makeId,
  snapshotPayslip,
  type BoxId,
  type LineKind,
  type Payslip,
  type PayslipLine,
  type Session,
} from "./core/types";
import { MONTH_LABELS, formatEuro, formatPlain } from "./ui/format";

interface Notice {
  tone: "ok" | "warn" | "error";
  text: string;
}

interface LockedFile {
  file: File;
  key: string;
  reason: PdfPasswordFailure;
}

function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function parseModeNote(payslip: Payslip): string | null {
  if (payslip.parseMode === "table") return "Lectura: tabla con cabeceras detectadas.";
  if (payslip.parseMode === "ocr") return "Lectura: OCR local; revisa las líneas.";
  if (payslip.parseMode === "lines") return "Lectura: líneas (no se reconoció una tabla); revisa las líneas.";
  return null;
}

function fileStamp(date = new Date()): string {
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(
    date.getMinutes(),
  )}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;
}

function AmountInput({
  value,
  onChange,
  ariaLabel,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));

  useEffect(() => {
    if (value === null) {
      if (draft.trim() !== "") setDraft("");
      return;
    }
    const parsed = parseAmount(draft);
    if (parsed === null || Math.abs(parsed - value) > 1e-9) setDraft(String(value));
  }, [value]);

  return (
    <input
      aria-label={ariaLabel}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={draft}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        if (next.trim() === "") {
          onChange(null);
          return;
        }
        const parsed = parseAmount(next);
        if (parsed !== null) onChange(parsed);
      }}
      onBlur={() => {
        if (parseAmount(draft) === null) setDraft(value === null ? "" : String(value));
      }}
    />
  );
}

function makeDemoPayslip(year: number): Payslip {
  const payslip = emptyPayslip(year, 1);
  payslip.label = "Ejemplo enero";
  payslip.provider = "Ejemplo";
  payslip.irpfBase = 1700;
  payslip.netPay = 1430;
  payslip.totalDevengos = 1800;
  payslip.totalDeducciones = 270;
  payslip.lines = [
    { id: makeId("line"), concept: "Salario base", amount: 1500, kind: "monetary", confidence: 1, source: "manual" },
    { id: makeId("line"), concept: "Plus convenio", amount: 200, kind: "monetary", confidence: 1, source: "manual" },
    { id: makeId("line"), concept: "DTO. CONT. COMUNES", amount: 150, kind: "ss_employee", confidence: 1, source: "manual" },
    { id: makeId("line"), concept: "RETENCIÓN IRPF", amount: 120, kind: "irpf_withholding", confidence: 1, source: "manual" },
    { id: makeId("line"), concept: "Cobee comida", amount: 100, kind: "exempt", confidence: 0.9, source: "manual" },
  ];
  payslip.initial = snapshotPayslip(payslip);
  return payslip;
}

export default function App() {
  const [session, setSession] = useState<Session>(() => emptySession());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [lockedFiles, setLockedFiles] = useState<LockedFile[]>([]);
  const [commonPassword, setCommonPassword] = useState("");
  const [filePasswords, setFilePasswords] = useState<Record<string, string>>({});
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});
  const [modalError, setModalError] = useState<string | null>(null);
  const [passwordCount, setPasswordCount] = useState(0);
  const passwordCache = useRef<string[]>([]);
  const pdfInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);

  const result = useMemo(() => aggregate(session.payslips), [session.payslips]);
  const selected = session.payslips.find((payslip) => payslip.id === selectedId) ?? null;

  useEffect(() => {
    const clearPasswords = () => {
      passwordCache.current = [];
    };
    window.addEventListener("pagehide", clearPasswords);
    return () => window.removeEventListener("pagehide", clearPasswords);
  }, []);

  function forgetCachedPasswords() {
    passwordCache.current = [];
    setPasswordCount(0);
  }

  function forgetPasswords() {
    forgetCachedPasswords();
    setNotice({ tone: "ok", text: "Contraseñas olvidadas." });
  }

  function cachePassword(password: string) {
    const next = rememberPassword(passwordCache.current, password);
    if (next.length === passwordCache.current.length) return;
    passwordCache.current = next;
    setPasswordCount(next.length);
  }

  function addImportedPayslips(imported: Payslip[]) {
    if (!imported.length) return;
    setSession((current) => ({ ...current, payslips: [...current.payslips, ...imported] }));
    setSelectedId(imported[0].id);
  }

  async function unlockFiles(targets: LockedFile[], password: string) {
    const imported: Payslip[] = [];
    const failures: Record<string, string> = {};
    const problems: string[] = [];

    let importPdf: typeof import("./lib/pdf").importPayslipFromPdf;
    try {
      ({ importPayslipFromPdf: importPdf } = await import("./lib/pdf"));
    } catch {
      setNotice({ tone: "error", text: "No se pudo cargar el lector de PDF." });
      return null;
    }

    for (const target of targets) {
      try {
        const importedResult = await importPdf(target.file, session.year, password);
        if (!importedResult.payslip) {
          failures[target.key] = "No se pudo construir la nómina.";
          continue;
        }
        imported.push(importedResult.payslip);
        if (importedResult.payslip.lines.length === 0) {
          problems.push(`${target.file.name}: no se detectaron líneas con importe`);
        } else if (importedResult.reviewCount > 0) {
          problems.push(
            `${target.file.name}: ${importedResult.reviewCount} ${importedResult.reviewCount === 1 ? "línea" : "líneas"} para revisar`,
          );
        }
      } catch (error) {
        if (error instanceof PdfPasswordError) {
          failures[target.key] = error.reason === "incorrect" ? "Contraseña incorrecta." : "Necesita contraseña.";
        } else {
          failures[target.key] = error instanceof Error ? error.message : "Error al leer el PDF.";
        }
      }
    }

    return { imported, failures, problems };
  }

  async function attemptUnlock(targets: LockedFile[], password: string): Promise<boolean> {
    setBusy(true);
    setModalError(null);
    try {
      const outcome = await unlockFiles(targets, password);
      if (!outcome) return false;

      const succeededKeys = new Set(targets.filter((target) => !outcome.failures[target.key]).map((target) => target.key));
      if (outcome.imported.length) {
        addImportedPayslips(outcome.imported);
        cachePassword(password);
      }
      setLockedFiles((current) => current.filter((item) => !succeededKeys.has(item.key)));
      setPasswordErrors((current) => {
        const next = { ...current };
        for (const key of succeededKeys) delete next[key];
        for (const [key, message] of Object.entries(outcome.failures)) next[key] = message;
        return next;
      });
      setFilePasswords((current) => {
        const next = { ...current };
        for (const target of targets) delete next[target.key];
        return next;
      });

      if (outcome.imported.length) {
        const suffix = outcome.problems.length ? ` · ${outcome.problems.join(" · ")}` : "";
        setNotice({ tone: outcome.problems.length ? "warn" : "ok", text: `${outcome.imported.length} nómina(s) importada(s).${suffix}` });
      }
      return outcome.imported.length > 0;
    } finally {
      setBusy(false);
    }
    return false;
  }

  async function handleCommonPassword() {
    if (!commonPassword) {
      setModalError("Introduce una contraseña.");
      return;
    }
    const password = commonPassword;
    setCommonPassword("");
    const opened = await attemptUnlock(lockedFiles, password);
    if (!opened) setModalError("Ningún PDF pendiente se abrió con esa contraseña.");
  }

  async function handleFilePassword(key: string) {
    const target = lockedFiles.find((item) => item.key === key);
    const password = filePasswords[key] ?? "";
    if (!target) return;
    if (!password) {
      setPasswordErrors((current) => ({ ...current, [key]: "Introduce una contraseña." }));
      return;
    }
    await attemptUnlock([target], password);
  }

  function skipLockedFiles() {
    setLockedFiles([]);
    setCommonPassword("");
    setFilePasswords({});
    setPasswordErrors({});
    setModalError(null);
    setNotice({ tone: "warn", text: "Se omitieron los PDFs protegidos." });
  }

  function updateSelected(updater: (payslip: Payslip) => Payslip) {
    if (!selectedId) return;
    setSession((current) => ({
      ...current,
      payslips: current.payslips.map((payslip) => (payslip.id === selectedId ? updater(payslip) : payslip)),
    }));
  }

  function patchSelected(patch: Partial<Payslip>) {
    updateSelected((payslip) => {
      const next = { ...payslip, ...patch };
      const changedAnchors = ANCHOR_FIELDS.filter((field) => field in patch);
      if (changedAnchors.length > 0) {
        const anchorSources = { ...(payslip.anchorSources ?? {}) };
        for (const field of changedAnchors) anchorSources[field] = "manual";
        next.anchorSources = anchorSources;
      }
      return next;
    });
  }

  function patchLine(lineId: string, patch: Partial<PayslipLine>) {
    updateSelected((payslip) => ({
      ...payslip,
      lines: payslip.lines.map((line) => (line.id === lineId ? { ...line, ...patch } : line)),
    }));
  }

  function addLine() {
    updateSelected((payslip) => ({
      ...payslip,
      lines: [
        ...payslip.lines,
        {
          id: makeId("line"),
          concept: "Nuevo concepto",
          amount: 0,
          kind: "unknown",
          confidence: 1,
          source: "manual",
        },
      ],
    }));
  }

  function toggleLineRedaction(lineId: string) {
    updateSelected((payslip) => {
      const toggle = (line: PayslipLine) =>
        line.id === lineId ? { ...line, redacted: !line.redacted } : line;
      return {
        ...payslip,
        lines: payslip.lines.map(toggle),
        initial: payslip.initial
          ? { ...payslip.initial, lines: payslip.initial.lines.map(toggle) }
          : payslip.initial,
      };
    });
  }

  function removeLine(lineId: string) {
    updateSelected((payslip) => ({
      ...payslip,
      lines: payslip.lines.filter((line) => line.id !== lineId),
    }));
  }

  function addManualPayslip() {
    const payslip = emptyPayslip(session.year, null);
    payslip.label = "Nómina manual";
    setSession((current) => ({ ...current, payslips: [...current.payslips, payslip] }));
    setSelectedId(payslip.id);
    setNotice(null);
  }

  function addDemoPayslip() {
    const payslip = makeDemoPayslip(session.year);
    setSession((current) => ({ ...current, payslips: [...current.payslips, payslip] }));
    setSelectedId(payslip.id);
    setNotice({ tone: "ok", text: "Ejemplo cargado. Las líneas se pueden editar." });
  }

  function removePayslip(id: string) {
    const remaining = session.payslips.filter((payslip) => payslip.id !== id);
    setSession((current) => ({ ...current, payslips: current.payslips.filter((payslip) => payslip.id !== id) }));
    if (selectedId === id) setSelectedId(remaining[0]?.id ?? null);
  }

  async function handleFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList).filter(
      (file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"),
    );
    if (!files.length) {
      setNotice({ tone: "error", text: "Selecciona uno o varios PDF de nómina." });
      return;
    }

    setBusy(true);
    setNotice(null);

    let importPdf: typeof import("./lib/pdf").importPayslipFromPdf;
    try {
      ({ importPayslipFromPdf: importPdf } = await import("./lib/pdf"));
    } catch {
      setNotice({ tone: "error", text: "No se pudo cargar el lector de PDF." });
      setBusy(false);
      return;
    }

    const imported: Payslip[] = [];
    const problems: string[] = [];
    const locked: LockedFile[] = [];

    for (const file of files) {
      let importedResult: Awaited<ReturnType<typeof importPdf>> | null = null;
      let passwordReason: PdfPasswordFailure | null = null;

      try {
        importedResult = await importPdf(file, session.year);
      } catch (error) {
        if (error instanceof PdfPasswordError) {
          passwordReason = error.reason;
        } else {
          problems.push(`${file.name}: ${error instanceof Error ? error.message : "error al leer el PDF"}`);
          continue;
        }
      }

      if (!importedResult && passwordReason) {
        for (const password of passwordCache.current) {
          try {
            importedResult = await importPdf(file, session.year, password);
            passwordReason = null;
            break;
          } catch (error) {
            if (error instanceof PdfPasswordError) {
              continue;
            }
            problems.push(`${file.name}: ${error instanceof Error ? error.message : "error al leer el PDF"}`);
            passwordReason = null;
            break;
          }
        }
      }

      if (!importedResult) {
        if (passwordReason) locked.push({ file, key: fileKey(file), reason: passwordReason });
        continue;
      }
      if (importedResult.needsOcr) {
        problems.push(`${file.name}: sin capa de texto y OCR no disponible`);
        continue;
      }
      if (!importedResult.payslip) {
        problems.push(`${file.name}: no se pudo construir la nómina`);
        continue;
      }
      imported.push(importedResult.payslip);
      if (importedResult.payslip.lines.length === 0) {
        problems.push(`${file.name}: no se detectaron líneas con importe`);
      } else if (importedResult.reviewCount > 0) {
        problems.push(
          `${file.name}: ${importedResult.reviewCount} ${importedResult.reviewCount === 1 ? "línea" : "líneas"} para revisar`,
        );
      }
    }

    if (imported.length) addImportedPayslips(imported);

    if (locked.length) {
      setLockedFiles(locked);
      setCommonPassword("");
      setFilePasswords({});
      setPasswordErrors({});
      setModalError(null);
    }

    const noticeParts: string[] = [];
    if (imported.length) noticeParts.push(`${imported.length} nómina(s) importada(s).`);
    if (locked.length) noticeParts.push(`${locked.length} PDF(s) necesitan contraseña.`);
    if (problems.length) noticeParts.push(problems.join(" · "));

    if (noticeParts.length) {
      setNotice({ tone: imported.length ? "warn" : "error", text: noticeParts.join(" · ") });
    } else {
      setNotice({ tone: "ok", text: "No se encontraron nóminas que importar." });
    }
    setBusy(false);
  }

  async function handleJsonFile(file: File) {
    try {
      const parsed = parseSession(await file.text());
      setSession(parsed);
      setSelectedId(parsed.payslips[0]?.id ?? null);
      setLockedFiles([]);
      setCommonPassword("");
      setFilePasswords({});
      setPasswordErrors({});
      setModalError(null);
      forgetCachedPasswords();
      setNotice({ tone: "ok", text: `Sesión importada: ${parsed.payslips.length} nómina(s).` });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "No se pudo importar la sesión." });
    }
  }

  function downloadJson(fileName: string, content: string) {
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function exportSession() {
    downloadJson(`nominas-renta-${session.year}-${fileStamp()}.json`, serializeSession(session));
    setNotice({ tone: "ok", text: "Sesión exportada como JSON." });
  }

  function exportDiagnostic() {
    if (session.payslips.length === 0) return;
    const report = buildDiagnosticReport(session, result);
    downloadJson(
      `nominas-renta-diagnostico-${session.year}-${fileStamp()}.json`,
      JSON.stringify(report, null, 2),
    );
    const missing = session.payslips.filter((payslip) => !payslip.initial).length;
    setNotice({
      tone: missing ? "warn" : "ok",
      text: missing
        ? `Diagnóstico exportado. ${missing} nómina(s) no tienen estado inicial; vuelve a importar sus PDFs para incluir la comparación.`
        : "Diagnóstico anónimo exportado.",
    });
  }

  function clearAll() {
    if (!window.confirm("¿Borrar todas las nóminas de esta sesión?")) return;
    setSession(emptySession(session.year));
    setSelectedId(null);
    setLockedFiles([]);
    setCommonPassword("");
    setFilePasswords({});
    setPasswordErrors({});
    setModalError(null);
    forgetCachedPasswords();
    setNotice(null);
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ tone: "ok", text: `${label} copiado al portapapeles.` });
    } catch {
      setNotice({ tone: "warn", text: "El navegador no ha permitido copiar; selecciona el número a mano." });
    }
  }

  function copyAllBoxes() {
    const lines = BOX_IDS.map((box) => `${box}\t${formatPlain(result.totals[box])}`);
    void copyText(lines.join("\n"), "Resumen de casillas");
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length) void handleFiles(event.dataTransfer.files);
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <div>
          <p className="eyebrow">Renta WEB Open · borrador local</p>
          <h1>De tus nóminas a las casillas.</h1>
          <p className="lede">
            Sube las nóminas del año, revisa las líneas y copia los cuatro totales en la simulación oficial.
            Sin backend, sin cuentas y sin analítica.
          </p>
        </div>
        <div className="privacy-pill" title="Los archivos se leen en esta pestaña; no se suben a ningún servidor.">
          <span aria-hidden="true">●</span> Todo ocurre en tu navegador
        </div>
      </header>

      <section className="totals" aria-label="Totales anuales">
        {BOX_IDS.map((box) => (
          <article className="total-card" key={box} title={BOX_HELP[box]}>
            <div className="total-head">
              <span className="box-id">Casilla {box}</span>
              <button className="link-button" type="button" onClick={() => void copyBox(box)}>
                Copiar
              </button>
            </div>
            <strong>{formatEuro(result.totals[box])}</strong>
            <p>{BOX_LABELS[box]}</p>
          </article>
        ))}
      </section>

      <div className="toolbar">
        <span>
          Año fiscal <strong>{session.year}</strong> · {session.payslips.length} nómina(s) ·{" "}
          {result.unknownCount} línea(s) sin clasificar
        </span>
        <button className="secondary" type="button" onClick={copyAllBoxes}>
          Copiar las 4 casillas
        </button>
      </div>

      {notice ? (
        <div className={`notice ${notice.tone}`} role="status" aria-live="polite">
          {notice.text}
        </div>
      ) : null}

      <div className="workspace">
        <aside className="sidebar">
          <section className="panel upload-panel">
            <h2>Nóminas del año</h2>
            <div
              className={`dropzone ${dragging ? "dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <p>Arrastra aquí uno o varios PDF.</p>
              <p className="muted">
                Solo se leen en esta pestaña. Si el PDF es una imagen, se aplica OCR local automáticamente. Si está
                protegido, se pide la contraseña.
              </p>
              <input
                ref={pdfInput}
                className="visually-hidden"
                type="file"
                accept="application/pdf,.pdf"
                multiple
                onChange={(event) => {
                  if (event.target.files) void handleFiles(event.target.files);
                  event.target.value = "";
                }}
              />
              <button type="button" disabled={busy} onClick={() => pdfInput.current?.click()}>
                {busy ? "Leyendo…" : "Elegir PDF"}
              </button>
            </div>

            <div className="button-row">
              <button type="button" className="secondary" onClick={addManualPayslip}>
                Añadir nómina manual
              </button>
              <button type="button" className="secondary" onClick={addDemoPayslip}>
                Cargar ejemplo
              </button>
            </div>

            <div className="button-row">
              <button type="button" className="secondary" onClick={exportSession}>
                Exportar sesión
              </button>
              <button
                type="button"
                className="secondary"
                onClick={exportDiagnostic}
                disabled={session.payslips.length === 0}
                title="JSON anónimo con la detección inicial, tus cambios, totales y avisos"
              >
                Exportar diagnóstico
              </button>
              <input
                ref={jsonInput}
                className="visually-hidden"
                type="file"
                accept="application/json,.json"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleJsonFile(file);
                  event.target.value = "";
                }}
              />
              <button type="button" className="secondary" onClick={() => jsonInput.current?.click()}>
                Importar sesión
              </button>
              <button type="button" className="danger-link" onClick={clearAll}>
                Borrar todo
              </button>
            </div>
          </section>

          <section className="panel">
            <h2>Tus nóminas</h2>
            {session.payslips.length === 0 ? (
              <p className="muted">
                Aún no hay nada. Sube un PDF o crea una nómina manual para empezar.
              </p>
            ) : (
              <ul className="payslip-list">
                {session.payslips.map((payslip) => (
                  <li key={payslip.id}>
                    <button
                      type="button"
                      className={`payslip-button ${payslip.id === selectedId ? "selected" : ""}`}
                      onClick={() => setSelectedId(payslip.id)}
                    >
                      <span>
                        <strong>{payslip.label || "Nómina"}</strong>
                        <small>
                          {payslip.month ? MONTH_LABELS[payslip.month] : "Sin mes"} · {payslip.lines.length} línea(s)
                        </small>
                      </span>
                      <span aria-hidden="true">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel">
            <h2>Revisión</h2>
            {result.issues.length === 0 ? (
              <p className="ok-text">Sin avisos: las sumas cuadran con los datos disponibles.</p>
            ) : (
              <ul className="issues">
                {result.issues.map((issue, index) => {
                  const owner = session.payslips.find((payslip) => payslip.id === issue.payslipId);
                  return (
                    <li key={`${issue.code}-${issue.payslipId ?? "all"}-${index}`} className={issue.severity}>
                      <strong>{owner?.label ?? (issue.severity === "info" ? "Info" : "Aviso")}</strong>
                      <span>{issue.message}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <details className="privacy-details">
              <summary>Cómo trata los datos</summary>
              <p>
                El PDF se lee con <code>pdf.js</code> dentro de esta pestaña y las líneas se procesan aquí mismo.
                Si no hay capa de texto, el OCR de <code>Tesseract.js</code> se ejecuta también en el navegador con
                los datos de idioma locales. Si un PDF está protegido, la contraseña se pide en un único paso y se
                guarda solo en memoria hasta cerrar la pestaña; no se incluye en el JSON exportado. No hay servidor,
                base de datos ni peticiones a APIs. Puedes comprobarlo en la pestaña Red del navegador.
              </p>
              <p>
                <strong>Exportar diagnóstico</strong> genera un JSON anónimo con la detección inicial, tus cambios,
                totales y avisos. Omite la etiqueta, la empresa, el fichero y los identificadores, y redacta correos,
                DNI/NIE, IBAN y teléfonos en los textos. Revisa los conceptos antes de compartirlo.
              </p>
              {passwordCount > 0 ? (
                <button type="button" className="secondary" onClick={forgetPasswords}>
                  Olvidar {passwordCount} contraseña(s)
                </button>
              ) : null}
            </details>
          </section>
        </aside>

        <main className="panel editor-panel">
          {!selected ? (
            <div className="empty-state">
              <h2>Selecciona una nómina</h2>
              <p>El editor mostrará sus líneas, la confianza de cada clasificación y los totales.</p>
              <button type="button" onClick={addManualPayslip}>
                Crear nómina manual
              </button>
            </div>
          ) : (
            <>
              <div className="editor-head">
                <div className="editor-title">
                  <label htmlFor="payslip-label">Nómina</label>
                  <input
                    id="payslip-label"
                    value={selected.label}
                    onChange={(event) => patchSelected({ label: event.target.value })}
                  />
                  {selected.sourceFile ? <small>PDF: {selected.sourceFile}</small> : <small>Sin fichero asociado</small>}
                </div>
                <button type="button" className="danger-link" onClick={() => removePayslip(selected.id)}>
                  Quitar
                </button>
              </div>

              {parseModeNote(selected) ? <p className="muted layout-note">{parseModeNote(selected)}</p> : null}

              <div className="fields">
                <label>
                  Mes
                  <select
                    value={selected.month ?? 0}
                    onChange={(event) => {
                      const month = Number(event.target.value);
                      patchSelected({ month: month === 0 ? null : month });
                    }}
                  >
                    {MONTH_LABELS.map((label, index) => (
                      <option key={label} value={index}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Proveedor
                  <input
                    value={selected.provider}
                    placeholder="A3Nom, Sage, Factorial…"
                    onChange={(event) => patchSelected({ provider: event.target.value })}
                  />
                </label>
                <label>
                  Base sujeta a retención
                  <AmountInput
                    ariaLabel="Base sujeta a retención"
                    value={selected.irpfBase}
                    onChange={(value) => patchSelected({ irpfBase: value })}
                  />
                </label>
                <label>
                  Neto a percibir
                  <AmountInput
                    ariaLabel="Neto a percibir"
                    value={selected.netPay}
                    onChange={(value) => patchSelected({ netPay: value })}
                  />
                </label>
                <label>
                  Total devengos
                  <AmountInput
                    ariaLabel="Total devengos"
                    value={selected.totalDevengos}
                    onChange={(value) => patchSelected({ totalDevengos: value })}
                  />
                </label>
                <label>
                  Total deducciones
                  <AmountInput
                    ariaLabel="Total deducciones"
                    value={selected.totalDeducciones}
                    onChange={(value) => patchSelected({ totalDeducciones: value })}
                  />
                </label>
              </div>

              <div className="table-wrap">
                <table className="lines-table">
                  <thead>
                    <tr>
                      <th>Concepto</th>
                      <th>Importe</th>
                      <th>Tipo</th>
                      <th>Casilla</th>
                      <th>Confianza</th>
                      <th aria-label="Acciones" />
                    </tr>
                  </thead>
                  <tbody>
                    {selected.lines.map((line) => (
                      <tr key={line.id}>
                        <td>
                          <input
                            aria-label="Concepto"
                            value={line.concept}
                            onChange={(event) =>
                              patchLine(line.id, { concept: event.target.value, source: "user" })
                            }
                          />
                        </td>
                        <td>
                          <AmountInput
                            ariaLabel="Importe"
                            value={line.amount}
                            onChange={(amount) => {
                              if (amount !== null) patchLine(line.id, { amount });
                            }}
                          />
                        </td>
                        <td>
                          <select
                            aria-label="Tipo"
                            value={line.kind}
                            onChange={(event) =>
                              patchLine(line.id, {
                                kind: event.target.value as LineKind,
                                confidence: 1,
                                source: "user",
                              })
                            }
                          >
                            {LINE_KINDS.map((kind) => (
                              <option key={kind} value={kind}>
                                {KIND_LABELS[kind]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="box-cell">{KIND_TO_BOX[line.kind] ?? "—"}</td>
                        <td>
                          <span
                            className={`confidence ${
                              line.kind === "unknown" || line.confidence < 0.7 ? "low" : ""
                            }`}
                          >
                            {Math.round(line.confidence * 100)}%
                          </span>
                        </td>
                        <td>
                          <div className="line-actions">
                            <button
                              type="button"
                              className="link-button"
                              aria-label={
                                line.redacted
                                  ? `Mostrar ${line.concept} en el diagnóstico`
                                  : `Anonimizar ${line.concept} en el diagnóstico`
                              }
                              aria-pressed={Boolean(line.redacted)}
                              title={
                                line.redacted
                                  ? "Este concepto se ocultará en el JSON de diagnóstico"
                                  : "Ocultar este concepto en el JSON de diagnóstico"
                              }
                              onClick={() => toggleLineRedaction(line.id)}
                            >
                              {line.redacted ? "Mostrar" : "Anonimizar"}
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Eliminar ${line.concept}`}
                              title="Eliminar línea"
                              onClick={() => removeLine(line.id)}
                            >
                              ×
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selected.lines.length === 0 ? (
                <p className="muted">Esta nómina no tiene líneas. Añade una manual o vuelve a subir el PDF.</p>
              ) : null}

              <div className="button-row">
                <button type="button" className="secondary" onClick={addLine}>
                  Añadir línea
                </button>
              </div>

              <p className="editor-hint">
                Cambia el tipo cuando la regla no acierte. Las líneas «Sin clasificar» no se suman. La validación
                compara la base sujeta y el neto con las líneas; si faltan conceptos, avisará.
              </p>
            </>
          )}
        </main>
      </div>

      {lockedFiles.length > 0 ? (
        <div className="modal-backdrop">
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="password-dialog-title">
            <h2 id="password-dialog-title">PDFs protegidos</h2>
            <p className="muted">
              {lockedFiles.length} archivo(s) necesitan contraseña. Prueba una contraseña común en todos o
              introduce una por archivo. Las contraseñas solo se guardan en memoria hasta cerrar la pestaña.
            </p>

            <div className="password-common">
              <label>
                Contraseña común
                <input
                  type="password"
                  autoComplete="off"
                  autoFocus
                  value={commonPassword}
                  disabled={busy}
                  onChange={(event) => setCommonPassword(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void handleCommonPassword();
                  }}
                />
              </label>
              <button type="button" disabled={busy || !commonPassword} onClick={() => void handleCommonPassword()}>
                {busy ? "Comprobando…" : "Probar en todos"}
              </button>
            </div>

            {modalError ? (
              <p className="modal-error" role="alert">
                {modalError}
              </p>
            ) : null}

            <ul className="locked-list">
              {lockedFiles.map((item) => (
                <li key={item.key}>
                  <div className="locked-file">
                    <strong>{item.file.name}</strong>
                    <small>{item.reason === "incorrect" ? "Contraseña incorrecta" : "Necesita contraseña"}</small>
                  </div>
                  <div className="locked-controls">
                    <input
                      type="password"
                      autoComplete="off"
                      aria-label={`Contraseña para ${item.file.name}`}
                      value={filePasswords[item.key] ?? ""}
                      disabled={busy}
                      onChange={(event) =>
                        setFilePasswords((current) => ({ ...current, [item.key]: event.target.value }))
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") void handleFilePassword(item.key);
                      }}
                    />
                    <button
                      type="button"
                      disabled={busy || !(filePasswords[item.key] ?? "")}
                      onClick={() => void handleFilePassword(item.key)}
                    >
                      Abrir
                    </button>
                  </div>
                  {passwordErrors[item.key] ? (
                    <p className="field-error" role="alert">
                      {passwordErrors[item.key]}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>

            <div className="modal-actions">
              <button type="button" className="secondary" disabled={busy} onClick={skipLockedFiles}>
                Omitir estos PDFs
              </button>
              {passwordCount > 0 ? (
                <button type="button" className="danger-link" disabled={busy} onClick={forgetPasswords}>
                  Olvidar contraseñas guardadas
                </button>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}

      <footer className="footer">
        <p>
          Herramienta local de preparación. No es asesoramiento fiscal ni envía la declaración: los números se
          copian a mano en la simulación oficial de Renta WEB Open.
        </p>
        <p>
          Sin backend, sin cookies, sin analítica. El OCR usa Tesseract.js y datos de idioma locales; las nóminas
          escaneadas se marcan para revisión humana.
        </p>
      </footer>
    </div>
  );

  function copyBox(box: BoxId) {
    void copyText(formatPlain(result.totals[box]), `Casilla ${box}`);
  }
}
