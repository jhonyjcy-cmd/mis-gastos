import type { Lang } from "@/src/i18n";

// BCP-47 locales used for Intl.NumberFormat per app language.
const LOCALE_MAP: Record<string, string> = {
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

// Currency symbol shown next to amounts. Follows the user's UI language and
// reasonable defaults for each market.
//  - es / en  → "$"  (USD, COP, MXN, ARS all use the "$" glyph)
//  - fr / de / pt / it → "€"
//  - ja / zh  → "¥"
//  - ko       → "₩"
//  - ru       → "₽"
const CURRENCY_SYMBOL_MAP: Record<string, string> = {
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

export function getCurrencySymbol(lang: Lang | string): string {
  return CURRENCY_SYMBOL_MAP[(lang as string) || "en"] || "$";
}

export function getLocaleFor(lang: Lang | string): string {
  return LOCALE_MAP[lang as string] || "en-US";
}

/**
 * Format a number with locale-aware thousands separators and 2 decimals.
 *  - es / de / it / pt:  47.400,00
 *  - en / ja / zh / ko:  47,400.00
 *  - fr / ru:            47 400,00 (with thin / NBSP space)
 */
export function formatNumber(value: number, lang: Lang | string): string {
  const n = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(getLocaleFor(lang), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    // Fallback for engines without full Intl support
    return n.toFixed(2);
  }
}

/**
 * Format an amount as money with the locale-aware currency SYMBOL and
 * locale-aware thousand / decimal separators.
 *   en → "$47,400.00"
 *   es → "$47.400,00"
 *   fr → "€47 400,00"
 *   ja → "¥47,400.00"
 */
export function formatMoney(value: number, lang: Lang | string): string {
  return `${getCurrencySymbol(lang)}${formatNumber(value, lang)}`;
}

/**
 * Format a YYYY-MM-DD ISO date according to the user's locale, using a short
 * numeric style (e.g. 12/03/26, 12.03.26, 2026/03/12 depending on language).
 */
export function formatDate(iso: string, lang: Lang | string): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  try {
    return new Intl.DateTimeFormat(getLocaleFor(lang), {
      year: "2-digit",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return `${d}/${mo}/${y.slice(2)}`;
  }
}
