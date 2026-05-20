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

/** True when the given currency renders the symbol BEFORE the digits
 *  (default for $ £ ¥ ₩ etc.); false means AFTER with a space (European
 *  convention for €).
 *
 *  We intentionally do this manually instead of relying on
 *  `Intl.NumberFormat({style: "currency"})` because the symbol position
 *  is engine-dependent: Hermes / older React-Native-Web emit "€0,05" for
 *  es-ES while Node and modern browsers emit "0,05 €". Doing the
 *  placement ourselves guarantees the cultural-correct output everywhere. */
function symbolGoesBefore(ccy: string): boolean {
  // Euro always follows European convention: AFTER with space.
  if (ccy === "EUR") return false;
  // All other currencies put the symbol BEFORE the digits.
  return true;
}

function placeSymbol(symbol: string, body: string, ccy: string): string {
  return symbolGoesBefore(ccy) ? `${symbol}${body}` : `${body} ${symbol}`;
}

/**
 * Format a COP amount as money.
 *
 *   formatMoney(47400, "es-ES", "EUR") → "0,05 €"     (symbol AFTER + space)
 *   formatMoney(47400, "fr-FR", "EUR") → "0,05 €"     (idem — French rule)
 *   formatMoney(47400, "de-DE", "EUR") → "0,05 €"
 *   formatMoney(47400, "en-US", "USD") → "$11.29"     (symbol BEFORE)
 *   formatMoney(47400, "en-GB", "GBP") → "£8.94"      (symbol BEFORE)
 *   formatMoney(47400, "es-CO", "COP") → "$47.400,00"
 *   formatMoney(47400, "ar-AE", "AED") → "د.إ 14.61"
 */
export function formatMoney(
  valueCop: number,
  lang: Lang | string,
  currency?: string
): string {
  const ccy = currency || resolveCurrency(lang as string);
  const converted = convertFromBase(valueCop, ccy);
  // Per product requirement: ALWAYS render 2 decimals, regardless of the
  // currency's real-world conventions (so a COP amount goes from "$88"
  // to "$88.03" — never silently drop the cents). JPY/KRW receipts that
  // truly have no cents will just show ".00" which is acceptable for
  // visual consistency across the dashboard.
  let body: string;
  try {
    body = new Intl.NumberFormat(resolveLocale(lang), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(converted);
  } catch {
    body = converted.toFixed(2);
  }
  return placeSymbol(symbolForCcy(ccy).trim(), body, ccy);
}

/**
 * Format a money value that is ALREADY in the target currency — i.e.
 * no COP-base conversion. Use this for per-wallet amounts whose value
 * was stored natively (e.g. a 50 USD gasto).
 *
 * Always renders 2 decimals so $88.03 USD is never silently truncated
 * to $88 anywhere in the UI (carousel cards, recent expenses, edit
 * screen, consolidated total, …).
 */
export function formatMoneyNative(
  value: number,
  lang: Lang | string,
  ccy: string,
): string {
  let body: string;
  try {
    body = new Intl.NumberFormat(resolveLocale(lang), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    body = value.toFixed(2);
  }
  return placeSymbol(symbolForCcy(ccy).trim(), body, ccy);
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
 * Format a YYYY-MM-DD ISO date according to the user's REGIONAL locale.
 *
 * Always pass the full region locale (e.g. "es-CO", "en-US", "es-ES")
 * — that's what makes Intl auto-swap the order:
 *
 *   formatDate("2026-05-18", "en-US") → "05/18/2026"   (US: MM/DD/YYYY)
 *   formatDate("2026-05-18", "es-CO") → "18/05/2026"   (CO: DD/MM/YYYY)
 *   formatDate("2026-05-18", "es-ES") → "18/05/2026"   (ES: DD/MM/YYYY)
 *   formatDate("2026-05-18", "de-DE") → "18.05.2026"   (DE: DD.MM.YYYY)
 *   formatDate("2026-05-18", "ja-JP") → "2026/05/18"   (JP: YYYY/MM/DD)
 *
 * 4-digit year is used by default so users always see the full year
 * (more readable on long expense lists across multiple years).
 */
export function formatDate(
  iso: string,
  langOrLocale: Lang | string,
  yearStyle: "numeric" | "2-digit" = "numeric",
): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  try {
    return new Intl.DateTimeFormat(resolveLocale(langOrLocale), {
      year: yearStyle,
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    // Defensive fallback — old engines that lack Intl on some locales.
    return yearStyle === "2-digit"
      ? `${d}/${mo}/${y.slice(2)}`
      : `${d}/${mo}/${y}`;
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
