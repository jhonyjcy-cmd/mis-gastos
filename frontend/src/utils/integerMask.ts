import { convertFromBase, symbolForCcy, resolveCurrency, BASE_CURRENCY } from "./currency";

/**
 * Integer money mask for the budget field. Always uses "." as the thousands
 * separator regardless of the user's UI language, and never inserts decimals.
 */
export function maskInteger(raw: string): string {
  if (raw == null) return "";
  let digits = "";
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") digits += ch;
  }
  if (!digits) return "";
  digits = digits.replace(/^0+(?=\d)/, "");
  if (digits === "") digits = "0";
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function unmaskInteger(masked: string): number {
  if (!masked) return NaN;
  const digits = masked.replace(/\D+/g, "");
  if (!digits) return NaN;
  return parseInt(digits, 10);
}

/**
 * Format a whole BASE-currency amount for read-only display. Accepts an
 * optional explicit `currency` code (preferred); falls back to looking up
 * the currency from the UI language.
 *
 * For the BASE currency (COP) we keep the dense integer mask ("$1.018.755").
 * For any other currency we run the value through Intl.NumberFormat with
 * 2 decimals because dividing a COP figure by ~4 200 rarely yields a clean
 * integer. JPY / KRW always render without decimals.
 */
export function formatIntegerMoney(
  valueCop: number,
  lang?: string,
  currency?: string
): string {
  const ccy = currency || resolveCurrency(lang);
  const symbol = symbolForCcy(ccy).trim();

  // Base currency (COP) keeps the dense integer mask: "$1.018.755".
  if (ccy === BASE_CURRENCY) {
    const n = Math.round(Number.isFinite(valueCop) ? valueCop : 0);
    const body = maskInteger(String(Math.abs(n))) || "0";
    return placeSymbol(symbol, body, ccy);
  }
  const converted = convertFromBase(Number(valueCop) || 0, ccy);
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
  return placeSymbol(symbol, body, ccy);
}

/** Identical helper to the one in format.ts — kept local so this module
 *  has no cyclic import with format.ts. EUR → AFTER with space, else
 *  symbol goes BEFORE the digits. */
function placeSymbol(symbol: string, body: string, ccy: string): string {
  return ccy === "EUR" ? `${body} ${symbol}` : `${symbol}${body}`;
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
