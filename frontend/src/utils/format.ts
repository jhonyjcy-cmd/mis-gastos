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
export function formatNumber(value: number, langOrLocale: Lang | string): string {
  const n = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(resolveLocale(langOrLocale), {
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

/** Resolve a BCP-47 locale string from either a language code ("es") or
 *  a fully-qualified locale ("es-CO"). Passing the full locale to the
 *  Intl APIs is what makes "DD/MM" vs "MM/DD" automatic per country. */
function resolveLocale(input: Lang | string): string {
  if (!input) return "en-US";
  // If the caller already passed a "xx-YY" string, trust it.
  if (typeof input === "string" && /-[A-Z]{2}$/.test(input)) return input;
  return LOCALE_MAP[input as string] || "en-US";
}

/**
 * Format a YYYY-MM-DD ISO date according to the user's locale.
 *
 * Pass either the bare language code ("es" → es-ES default) OR the
 * full region locale ("es-CO" → DD/MM/YY, "en-US" → MM/DD/YY,
 * "ar-AE" → uses Arabic numerals and Hijri-aware rendering when supported).
 */
export function formatDate(iso: string, langOrLocale: Lang | string): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  try {
    return new Intl.DateTimeFormat(resolveLocale(langOrLocale), {
      year: "2-digit",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return `${d}/${mo}/${y.slice(2)}`;
  }
}

/** Full date+time formatter (e.g. "5/18/26, 11:45 PM" en-US,
 *  "18/05/26, 23:45" es-CO, "18.05.26, 23:45" de-DE). */
export function formatDateTime(d: Date, langOrLocale: Lang | string): string {
  try {
    return new Intl.DateTimeFormat(resolveLocale(langOrLocale), {
      year: "2-digit",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

/** Time-only formatter. Automatically picks 12h (AM/PM) for US / Latam
 *  locales and 24h for ES / FR / DE / IT / etc. via Intl. */
export function formatTime(d: Date, langOrLocale: Lang | string): string {
  try {
    return new Intl.DateTimeFormat(resolveLocale(langOrLocale), {
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return d.toLocaleTimeString();
  }
}
