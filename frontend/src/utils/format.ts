import type { Lang } from "@/src/i18n";
import { convertFromBase, symbolForLang } from "@/src/utils/currency";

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

/** Currency symbol shown next to amounts — derived from the active currency
 *  (which is itself derived from the language). The picker on the dashboard
 *  flips the language, which flips the currency, which flips this symbol. */
export function getCurrencySymbol(lang: Lang | string): string {
  return symbolForLang(lang as string);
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
 * locale-aware thousand / decimal separators. The input `value` is always
 * in BASE currency (COP); we convert it to the active display currency
 * before formatting.
 *
 *   en (USD) → "$11.29"        (was 47,400 COP)
 *   es (COP) → "$47.400,00"
 *   fr (EUR) → "€10,53"
 *   ja (JPY) → "¥1,693"
 */
export function formatMoney(valueCop: number, lang: Lang | string): string {
  const converted = convertFromBase(valueCop, lang as string);
  return `${getCurrencySymbol(lang)}${formatNumber(converted, lang)}`;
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
