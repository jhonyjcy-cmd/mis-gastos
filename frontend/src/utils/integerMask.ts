/**
 * Integer money mask for the budget field. Always uses "." as the thousands
 * separator regardless of the user's UI language, and never inserts decimals.
 *
 *   typed "47000"       → "47.000"
 *   typed "4700000"     → "4.700.000"
 *   typed "47.000"      → "47.000"   (re-apply on already-masked value)
 *   typed ""            → ""
 *
 * The display always represents a whole integer; decimal characters that
 * sneak in (".", ",") are ignored.
 */
export function maskInteger(raw: string): string {
  if (raw == null) return "";
  // Keep digits only; drop any thousand separators OR decimal attempts.
  let digits = "";
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") digits += ch;
  }
  if (!digits) return "";
  // Strip leading zeros (keep one if the number is literally "0").
  digits = digits.replace(/^0+(?=\d)/, "");
  if (digits === "") digits = "0";
  // Insert "." every 3 digits from the right.
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Inverse: parse a masked integer like "47.000" back into a JS number. */
export function unmaskInteger(masked: string): number {
  if (!masked) return NaN;
  const digits = masked.replace(/\D+/g, "");
  if (!digits) return NaN;
  return parseInt(digits, 10);
}

/**
 * Format a whole number with "." thousands for read-only display. Accepts an
 * optional language code so the currency SYMBOL adapts to the user region.
 *   formatIntegerMoney(47000, "en") → "$47.000"
 *   formatIntegerMoney(47000, "fr") → "€47.000"
 *   formatIntegerMoney(47000, "ja") → "¥47.000"
 */
export function formatIntegerMoney(value: number, lang?: string): string {
  const n = Math.round(Number.isFinite(value) ? value : 0);
  const body = maskInteger(String(Math.abs(n))) || "0";
  // Lazy import to avoid a hard dependency cycle (format.ts ↔ integerMask.ts).
  // We only need the symbol map; default to "$".
  const symbol = getCurrencySymbolSafe(lang);
  return `${symbol}${body}`;
}

function getCurrencySymbolSafe(lang?: string): string {
  if (!lang) return "$";
  const map: Record<string, string> = {
    es: "$",
    en: "$",
    fr: "€",
    de: "€",
    pt: "€",
    it: "€",
    ja: "¥",
    zh: "¥",
    ko: "₩",
    ru: "₽",
  };
  return map[lang] || "$";
}
