const MONTH_NAMES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

export function normalizeConcept(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseAmount(raw: string): number | null {
  let value = raw
    .replace(/\u00a0/g, " ")
    .replace(/€|eur(?:os?)?/gi, "")
    .replace(/\s+/g, "")
    .trim();

  if (!value) return null;

  let negative = false;
  if (value.startsWith("(") && value.endsWith(")")) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (value.startsWith("-")) {
    negative = true;
    value = value.slice(1);
  }
  if (value.startsWith("+")) value = value.slice(1);
  if (!/^\d[\d.,]*$/.test(value)) return null;

  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");

  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      value = value.replace(/\./g, "").replace(",", ".");
    } else {
      value = value.replace(/,/g, "");
    }
  } else if (lastComma >= 0) {
    const decimals = value.length - lastComma - 1;
    value = decimals === 3 ? value.replace(/,/g, "") : value.replace(",", ".");
  } else if (lastDot >= 0) {
    const decimals = value.length - lastDot - 1;
    if (decimals === 3) value = value.replace(/\./g, "");
  }

  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  return Math.round((negative ? -amount : amount) * 100) / 100;
}

export function parseTrailingAmount(line: string): { concept: string; amount: number } | null {
  const match = line.match(/^(.*?)(\(?-?\d[\d.,]*\)?\s*€?)\s*$/);
  if (!match) return null;

  const concept = match[1].replace(/[.\-–—:;,\s]+$/g, "").trim();
  const amount = parseAmount(match[2]);
  if (!concept || amount === null) return null;
  return { concept, amount };
}

export function detectMonth(text: string): number | null {
  const normalized = normalizeConcept(text);
  for (let index = 0; index < MONTH_NAMES.length; index += 1) {
    if (new RegExp(`\\b${MONTH_NAMES[index]}\\b`).test(normalized)) return index + 1;
  }
  return null;
}

export function isLikelyUsefulText(text: string): boolean {
  const stripped = text.replace(/\s+/g, "");
  if (stripped.length < 10) return false;
  const cidChars = (stripped.match(/\(cid:\d+\)/g) ?? []).join("").length;
  const cidHeavy = cidChars / stripped.length;
  const replacementHeavy = (stripped.match(/\uFFFD/g)?.length ?? 0) / stripped.length;
  return cidHeavy < 0.2 && replacementHeavy < 0.2;
}
