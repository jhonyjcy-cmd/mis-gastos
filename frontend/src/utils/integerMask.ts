import { convertFromBase, symbolForLang, currencyForLang, isBaseLang } from "./currency";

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
 * Format a whole BASE-currency amount for read-only display. Accepts the
 * user language and converts to the active display currency before masking.
 *
 *   formatIntegerMoney(1018755, "es") → "$1.018.755"      (COP — no conv)
 *   formatIntegerMoney(1018755, "en") → "$242.56"          (USD — converted)
 *   formatIntegerMoney(1018755, "fr") → "€226,39"          (EUR — converted)
 *   formatIntegerMoney(1018755, "ja") → "¥36.384"          (JPY — converted)
 *
 * For the base currency we keep the integer mask ("47.000"). For other
 * currencies we switch to a 2-decimal locale-formatted number because
 * dividing a COP amount by 4 200 rarely yields a clean integer.
 */
export function formatIntegerMoney(valueCop: number, lang?: string): string {
  const symbol = symbolForLang(lang);
  if (isBaseLang(lang)) {
    const n = Math.round(Number.isFinite(valueCop) ? valueCop : 0);
    const body = maskInteger(String(Math.abs(n))) || "0";
    return `${symbol}${body}`;
  }
  // Convert COP → target currency. Use locale-aware formatting with 2
  // decimals so small numbers stay readable (e.g. $242.56 instead of $243).
  const converted = convertFromBase(Number(valueCop) || 0, lang);
  const ccy = currencyForLang(lang);
  // Currencies that traditionally don't use decimal places (JPY, KRW)
  // should still display whole numbers even after conversion.
  const noDecimals = ccy === "JPY" || ccy === "KRW";
  let body: string;
  try {
    body = new Intl.NumberFormat(getLocaleFor(lang), {
      minimumFractionDigits: noDecimals ? 0 : 2,
      maximumFractionDigits: noDecimals ? 0 : 2,
    }).format(converted);
  } catch {
    body = noDecimals ? String(Math.round(converted)) : converted.toFixed(2);
  }
  return `${symbol}${body}`;
}

function getLocaleFor(lang?: string): string {
  const map: Record<string, string> = {
    es: "es-ES",
    en: "en-US",
    fr: "fr-FR",
    de: "de-DE",
    pt: "pt-PT",
    it: "it-IT",
    ja: "ja-JP",
    zh: "zh-CN",
    ko: "ko-KR",
    ru: "ru-RU",
  };
  return map[lang || "en"] || "en-US";
}
