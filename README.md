# Nóminas → Renta WEB Open

Local-first Spanish payroll aggregator. It turns monthly payroll PDFs into the four annual boxes needed to fill the official Renta WEB Open simulator:

| Box | Meaning |
| --- | --- |
| `0003` | Retribuciones dinerarias |
| `0004` | Retribuciones en especie (non-exempt portion) |
| `0013` | Cotizaciones a la Seguridad Social (employee share) |
| `0596` | Retenciones e ingresos a cuenta (IRPF withheld) |

It is **not** an IRPF calculator. It does not calculate tax brackets, regional deductions or family minimums; the official simulator owns that. The app aggregates, shows its work, and asks a human to review ambiguous lines.

## Privacy model

- All PDF reading, parsing and aggregation happen in the browser tab.
- No backend, no database, no analytics, no cookies and no `localStorage` persistence.
- Saving is explicit: the user downloads a JSON file; importing that file restores the session.
- `pdf.js` and its worker are bundled and served from the same origin.
- For image-only PDFs, `tesseract.js` runs in a browser worker with a bundled Spanish language pack (`public/tessdata/spa.traineddata.gz`) and a bundled WASM core. It does not use the Tesseract CDN or cache language data.
- Password-protected PDFs are unlocked with passwords supplied by the user in the UI. Passwords stay in memory for the current tab only; they are never written to `localStorage`, the exported session JSON, URLs or logs.
- The anonymized diagnostic export omits labels, providers, source files and IDs, and redacts common identifiers in text. It keeps concepts and amounts so detection rules can be debugged; review the concepts before sharing.
- The only network requests in the Network tab are the app's own assets. The production preview was checked for this.

## Quick start

Requirements: Node.js 20+ (the development environment used Node 24).

```bash
npm install
npm run dev
```

Other commands:

```bash
npm test          # unit tests (Vitest)
npm run build     # tsc -b && vite build
npm run preview   # serve dist/ locally
```

The app is static. `vite.config.ts` sets `base: "./"` so `dist/` works from a subpath such as a GitHub Pages project site.

## What works today

- **Text PDFs**: `pdfjs-dist` extracts text items, rows are grouped and cells in the same row are split into logical lines. A two-column layout is handled by merging amount-only cells with the concept on their left.
- **Protected PDFs**: password-protected PDFs are opened with `pdf.js` and the password the user provides. The UI collects all locked files in one dialog, tries a common password across them, and falls back to a per-file password. Successful passwords are cached in memory for the current tab and tried on later files; there is no persistence and a button clears the cache.
- **Local OCR fallback**: when a PDF has no usable text layer, pages are rendered at 300 dpi and OCRed with Tesseract.js (LSTM, Spanish). Words are turned back into rows and two-column lines with the same grouping rules. Every OCR line is marked for human review. No OCR call leaves the browser.
- **Footer anchors**: `BASE SUJETA A RETENCIÓN DEL IRPF`, `LIQUIDO A PERCIBIR`, `TOTAL DEVENGO` and `TOTAL DEDU.` are read as validation anchors, not as payable lines. Each payslip records `parseMode`, `headerDetected` and the source of each anchor (`table-totals`, `table-label`, `footer-line`, `manual` or `ambiguous`).
- **Layout safeguards**: if the table headers are not recognized, the app falls back to the generic line parser and marks `headerDetected: false`; the editor shows the reading mode. If a detected net anchor conflicts with `total devengos - total deducciones`, it is discarded as `ambiguous` instead of producing a false "missing lines" warning.
- **Rule classifier**: a first-match rule set classifies amounts as monetary, in-kind, employee Social Security, IRPF withholding, exempt, in-kind deduction, employer cost, intermediate base, other deduction, ignore, or unknown. The payroll section (`devengos` or `deducciones`) is passed from the table parser, so the same concept can be classified differently in each column.
- **Human review**: every line can be edited (concept, amount, type) and added or removed. Changing a type marks the line as user-classified.
- **Totals and validation**: the four box totals are recomputed from the lines. Per payslip, the app checks `monetary` or `monetary + in_kind` against the declared IRPF base, checks `total devengos` against `monetary + in_kind + exempt`, checks `total deducciones` against `employee SS + IRPF + other deductions + in-kind deduction`, and checks the declared net against `monetary - employee SS - IRPF - other deductions`. When the declared totals agree with the lines but the net anchor does not, the warning says the net anchor or totals are suspect instead of blaming missing lines.
- **Session JSON**: export and import are explicit. The import validates the schema and gives a readable error. Exports use timestamped filenames so repeated downloads do not collide.
- **Anonymized diagnostic export**: every payslip keeps an initial snapshot of what the parser detected. `Exportar diagnóstico` downloads a JSON with the initial lines, the current lines, line and anchor changes, totals and validation issues. It also includes `parseMode`, `headerDetected` and `anchorSources` so a failed layout can be diagnosed without the PDF. Labels, providers, source files and IDs are omitted; emails, DNI/NIE, IBAN, phones and card-like numbers are redacted in text. Each line has an `Anonimizar` button that replaces its concept with `[concepto anonimizado]` in both the initial and current snapshots of the diagnostic JSON; the flag is kept in the session export so it survives a round-trip. This is meant for sharing a reproducible failure with a collaborator without sending the PDFs.
- **Layout fixtures**: in addition to the synthetic PDFs, `src/core/layout.formats.test.ts` covers plural headers, a payroll without in-kind lines, an intentionally conflicting net anchor, and the text-line fallback. These are geometry-level fixtures, not real personal data.
- **Sample fixtures**: `samples/sample-nomina.pdf`, `samples/sample-nomina-escaneada.pdf` and `samples/sample-nomina-columnas.pdf` are synthetic and generated by their scripts. Neither contains real personal data. The `*-protegida.pdf` variants use the same content encrypted with the user password `nomina2026` (owner password `propietario2026`); they exist to exercise the password flow and contain no real personal data.

A manual verification with the text sample produced `0003 = 1,700.00`, `0004 = 0.00`, `0013 = 150.00`, `0596 = 120.00`, with one exempt line shown for review. Reclassifying the exempt line to monetary moved `0003` to `1,800.00` and triggered both base and net mismatch warnings, as intended. The scanned sample goes through local OCR and also produced `0003 = 1,700.00`, `0013 = 150.00`, `0596 = 120.00`, with all five lines flagged for review. The protected text and scanned samples produce the same totals after unlocking with `nomina2026`. The column sample, which mirrors the April layout with `CONCEPTO` / `DEVENGO` / `DEDUCCIONES`, produced `0003 = 2,280.00`, `0004 = 220.00`, `0013 = 160.88`, `0596 = 344.28` with `total devengos = 2,500.00`, `total deducciones = 725.16`, `neto = 1,774.84` and no warnings.

## Deploy to GitHub Pages

GitHub Pages can host the static `dist/` output. The repository includes `.github/workflows/deploy.yml`, which runs the tests, builds the app and deploys `dist/` on every push to `main` (or from the Actions tab with `workflow_dispatch`).

1. Open the repository on GitHub: **Settings → Pages → Build and deployment**.
2. Set **Source** to **GitHub Actions**.
3. Push to `main`, or run **Deploy to GitHub Pages** from the **Actions** tab.
4. The site is published at `https://<owner>.github.io/<repository>/`. The project uses `base: "./"`, so the same build works from that subpath.

For a user or organization site, the repository must be named `<owner>.github.io`; for a project site, the address includes the repository name. GitHub Pages on the Free plan requires a public repository for Pages; a Pages site is publicly reachable even when the repository is private on plans that allow it. Do not put real payslips in the repository: the sample PDFs are synthetic.

**Privacy:** the app has no backend, no upload endpoint and no analytics. A PDF selected in the browser is read with the File API and stays in that tab; there is no network request that carries its contents. GitHub Pages only serves the HTML, JavaScript, CSS, WASM and sample assets. As a static host, GitHub logs the visitor's IP address for security purposes when a Pages site is visited, whether or not the visitor is signed in to GitHub; see GitHub's Pages documentation and privacy statement. That is request metadata, not the contents of documents processed by the app.

## What is deliberately not here yet

- **An LLM classifier.** The `Classifier` interface is in `src/core/classify.ts`; the first implementation is the rule set. No cloud model is called.
- **TypeSafe.ai.** TypeSafe's System One models are a hosted API, not an on-device model. Sending payroll concepts would break the local-first promise unless it were an explicit opt-in and only concept text (never amounts, names or the PDF) were sent. The rule baseline should be measured first; a learned classifier only earns its place if it beats that baseline on a labeled corpus.
- **Persistence.** There is no automatic save. This is intentional for the first slice; opt-in persistence can be added after the data model is stable.
- **OCR quality.** Tesseract is a generic OCR engine. It works on the synthetic 300 dpi samples and on clean scans, but handwritten, skewed, low-resolution or heavily styled payrolls will need manual correction. OCR does not try to guess silently: all OCR lines are flagged for review. Real scanned payslips should be added to the corpus before trusting the fallback blindly.
- **Provider-specific PDF profiles.** The layout heuristic is generic. Real payrolls from A3Nom, Sage, Factorial, PayFit and others should be collected as a labeled corpus before adding provider rules.

## Mapping and caveats

- `0003` is the sum of lines classified `monetary`. The footer base is a cross-check, not the source of truth.
- `0004` is the sum of `in_kind` lines. Exempt portions are a separate `exempt` bucket and never enter `0003`. In-kind deductions are a separate `in_kind_deduction` bucket: they count in the payroll's total deductions but do not reduce the cash net, because the in-kind pay is also outside `0003`. Limits for meal cards, transport, health insurance and similar benefits depend on the year and region; the UI surfaces them for human review rather than deciding automatically.
- `0013` includes only employee contributions (`DTO. CONT. COMUNES`, unemployment, vocational training, overtime, solidarity contribution). Employer cost lines such as `AT y EP` and `FOGASA` are classified `employer_cost` and are excluded.
- `0596` is the sum of actual `irpf_withholding` lines. December regularization is naturally included because the sum is line-based.
- The base check `monetary` or `monetary + in_kind ≈ BASE SUJETA A RETENCIÓN` is a heuristic, because in-kind pay can be outside the withholding base. A mismatch is a review prompt, not proof that the payroll is wrong.
- The net check subtracts `other_deduction` lines too. Unknown lines are deliberately not counted; the UI keeps them visible and reports how much is unclassified.

## Development notes

- `src/core/` is pure TypeScript and has no React or DOM dependency. `pdf.js` lives in `src/lib/pdf.ts`, `src/lib/ocr.ts` owns the browser OCR fallback, and the UI lives in `src/App.tsx`.
- `Classifier.classify()` receives a concept plus an optional section and returns `kind`, `confidence`, `reason`. Rules may be limited to `deducciones`, which is how “Horas extra” and the in-kind deduction counterpart are disambiguated between pay and employee deduction.
- `src/core/layout.ts` owns text-item grouping, the column-aware main-table parser, footer/total anchors and payslip construction. `buildPayslipFromRawItems()` uses the `CONCEPTO` / `DEVENGO` / `DEDUCCION` header positions when present, records `headerDetected: true` and anchor sources, and falls back to the generic line parser otherwise. A net anchor that conflicts with the declared totals is discarded as `ambiguous`. `src/core/ocr.ts` converts OCR word boxes into the same row/line model. `src/core/aggregate.ts` owns totals and validation.
- `src/core/diagnostics.ts` builds the anonymized diagnostic report from the session and aggregate result. `Payslip.initial` is a deep snapshot captured when a payslip is built, so later edits can be compared line by line.
- `src/core/password.ts` owns the typed password failure and the in-memory password cache helper. `src/lib/pdf.ts` maps PDF.js `PasswordException` codes to `required` or `incorrect`; the same password is passed to the OCR path so a protected scan is not unlocked twice.
- The classifier's reasons and all UI copy are in Spanish because they are user-facing. Code identifiers and types are English.
- The PDF reader and the OCR engine are loaded with dynamic imports, so the initial bundle does not pull `pdf.js` or Tesseract.js until a PDF is selected.
- OCR assets: `tesseract.js` (Apache-2.0), `tesseract.js-core` (Apache-2.0), and the Spanish traineddata from `@tesseract.js-data/spa` (MIT) are bundled locally. The language file is committed at `public/tessdata/spa.traineddata.gz` to keep runtime requests same-origin.

## Licencia

Sin licencia declarada por el momento.
