import type { Lang } from "@/src/i18n";
import { convertFromBase, symbolForCcy, resolveCurrency } from "@/src/utils/currency";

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

/** Currency symbol shown next to amounts. Prefer passing an explicit
 *  ISO-4217 code; the second form (a UI language string) is kept for
 *  back-compat with older call sites. */
export function getCurrencySymbol(langOrCcy: Lang | string): string {
  return symbolForCcy(resolveCurrency(langOrCcy as string));
}

export function getLocaleFor(lang: Lang | string): string {
  return LOCALE_MAP[lang as string] || "en-US";
}

/**
 * Format a number with locale-aware thousands separators and 2 decimals.
 */
export function formatNumber(value: number, lang: Lang | string): string {
  const n = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(getLocaleFor(lang), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return n.toFixed(2);
  }
}

/**
 * Format a COP amount as money using the active CURRENCY for symbol &
 * conversion, and the active LANGUAGE for thousand / decimal separators.
 *
 * - `lang` is mandatory (drives separators / locale).
 * - `currency` is optional; when omitted we fall back to a currency
 *   inferred from the language (legacy single-currency-per-language path).
 *
 *   formatMoney(47400, "es", "COP") → "$47.400,00"
 *   formatMoney(47400, "es", "MXN") → "$193,47"
 *   formatMoney(47400, "es", "EUR") → "€10,53"
 *   formatMoney(47400, "en", "USD") → "$11.29"
 */
export function formatMoney(
  valueCop: number,
  lang: Lang | string,
  currency?: string
): string {
  const ccy = currency || resolveCurrency(lang as string);
  const converted = convertFromBase(valueCop, ccy);
  return `${symbolForCcy(ccy)}${formatNumber(converted, lang)}`;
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
