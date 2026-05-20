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
 * Decimal-aware variant for currencies that carry cents (USD, EUR, GBP,
 * MXN, BRL, etc.). Accepts both "." and "," as decimal separator while
 * the user is typing, and preserves up to 2 decimal digits — so an
 * 88.03 USD receipt round-trips through the edit screen without being
 * silently floored to 88 (which is what the old maskInteger / Math.round
 * pair used to do).
 */
export function maskDecimal(raw: string): string {
  if (raw == null) return "";
  // Normalise the user-typed separator: only ONE decimal separator allowed,
  // always rendered as "." in the output.
  const cleaned = raw.replace(/[,]/g, ".");
  // Keep digits and at most one dot.
  let intPart = "";
  let decPart = "";
  let seenDot = false;
  for (const ch of cleaned) {
    if (ch === ".") {
      if (seenDot) continue;
      seenDot = true;
    } else if (ch >= "0" && ch <= "9") {
      if (seenDot) {
        if (decPart.length < 2) decPart += ch;
      } else {
        intPart += ch;
      }
    }
  }
  intPart = intPart.replace(/^0+(?=\d)/, "");
  if (!intPart && !seenDot) return "";
  if (!intPart) intPart = "0";
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  // Re-using the same thousand-dot we use elsewhere; "." reserved as the
  // mid-input decimal marker. To distinguish, we ALWAYS render the
  // decimal portion with comma — the most-readable convention for both
  // LATAM and most of Europe — and the unmask step accepts either.
  return seenDot ? `${formattedInt},${decPart}` : formattedInt;
}

/**
 * Inverse of maskDecimal. Returns NaN on garbage, otherwise a positive
 * float with up to 2 decimals. Uses comma OR dot as the decimal mark.
 */
export function unmaskDecimal(masked: string): number {
  if (!masked) return NaN;
  // Normalise to a JS-parseable float: strip thousand dots, swap
  // decimal comma for dot.
  // We assume the LAST comma OR the last "." with 1-2 trailing digits
  // is the decimal mark (matching how we emit it from maskDecimal,
  // which always uses ",").
  const trimmed = masked.trim();
  const lastComma = trimmed.lastIndexOf(",");
  const lastDot = trimmed.lastIndexOf(".");
  let intRaw = trimmed;
  let decRaw = "";
  if (lastComma > lastDot) {
    intRaw = trimmed.slice(0, lastComma);
    decRaw = trimmed.slice(lastComma + 1);
  } else if (lastDot > -1 && lastDot > lastComma) {
    const tail = trimmed.slice(lastDot + 1);
    if (/^\d{1,2}$/.test(tail)) {
      intRaw = trimmed.slice(0, lastDot);
      decRaw = tail;
    }
  }
  const intDigits = intRaw.replace(/\D+/g, "") || "0";
  const decDigits = decRaw.replace(/\D+/g, "").slice(0, 2);
  const n = Number(decDigits ? `${intDigits}.${decDigits}` : intDigits);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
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
