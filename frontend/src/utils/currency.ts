/**
 * Global currency conversion layer.
 *
 * All `monto` values stored in Supabase are kept in ONE base currency
 * (Colombian peso, COP) — that is the user's local market. The picker on
 * the dashboard (the 🌐 planet button) lets the user view the same amounts
 * expressed in a different currency without ever mutating the stored data.
 *
 * Rates are STATIC approximations (Q2 2026) — they are good enough for
 * day-to-day UI display, but should not be relied on for tax / accounting.
 * To upgrade to live rates later, swap COP_PER_UNIT with a fetch to
 * `frankfurter.app` or `exchangerate.host` and cache it for an hour.
 */

export const BASE_CURRENCY = "COP";

/** 1 unit of TARGET currency = N units of BASE_CURRENCY (COP). */
export const COP_PER_UNIT: Record<string, number> = {
  COP: 1,
  USD: 4200,
  EUR: 4500,
  GBP: 5300,
  JPY: 28,
  BRL: 740,
  MXN: 245,
  ARS: 4.5,
  CNY: 580,
  KRW: 3,
  RUB: 45,
  INR: 50,
  CHF: 4700,
  CAD: 3000,
  AUD: 2700,
};

/** Map UI language → currency code shown on screen. */
export const LANG_TO_CCY: Record<string, string> = {
  es: "COP", // Spanish (LatAm default — base, no conversion)
  en: "USD",
  fr: "EUR",
  de: "EUR",
  pt: "EUR",
  it: "EUR",
  ja: "JPY",
  zh: "CNY",
  ko: "KRW",
  ru: "RUB",
};

const SYMBOL_BY_CCY: Record<string, string> = {
  COP: "$",
  USD: "$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  BRL: "R$",
  MXN: "$",
  ARS: "$",
  CNY: "¥",
  KRW: "₩",
  RUB: "₽",
  INR: "₹",
  CHF: "Fr",
  CAD: "$",
  AUD: "$",
};

export function currencyForLang(lang: string | undefined | null): string {
  if (!lang) return "USD";
  return LANG_TO_CCY[lang] || "USD";
}

export function symbolForCcy(ccy: string): string {
  return SYMBOL_BY_CCY[ccy] || "$";
}

export function symbolForLang(lang: string | undefined | null): string {
  return symbolForCcy(currencyForLang(lang));
}

/**
 * Convert an amount from BASE (COP) into the currency that corresponds to
 * the given UI language. Returns the original number when the target IS
 * the base currency, or when the language has no rate configured.
 */
export function convertFromBase(amountCop: number, lang: string | undefined | null): number {
  const ccy = currencyForLang(lang);
  if (ccy === BASE_CURRENCY) return amountCop;
  const rate = COP_PER_UNIT[ccy];
  if (!rate || rate <= 0) return amountCop;
  return amountCop / rate;
}

/**
 * Inverse: convert a value the user typed in their display currency back
 * into COP for storage. Used by the budget input and edit-expense screen.
 */
export function convertToBase(amount: number, lang: string | undefined | null): number {
  const ccy = currencyForLang(lang);
  if (ccy === BASE_CURRENCY) return amount;
  const rate = COP_PER_UNIT[ccy];
  if (!rate || rate <= 0) return amount;
  return amount * rate;
}

/** True when the active language uses the base currency (i.e. no conversion). */
export function isBaseLang(lang: string | undefined | null): boolean {
  return currencyForLang(lang) === BASE_CURRENCY;
}
