/**
 * Global region + currency layer.
 *
 * Every monto stored in Supabase is in ONE base currency (Colombian peso,
 * COP) because that is the user's home market. The dashboard "planet"
 * picker lets the user switch their REGION (Colombia, Spain, Mexico, US,
 * France, …) — each region implies BOTH a UI language AND a display
 * currency. We never mutate stored amounts, only convert them for
 * presentation.
 *
 * Rates are STATIC approximations (Q2 2026). For production accuracy,
 * swap COP_PER_UNIT with a cached fetch to `frankfurter.app` (no API key
 * needed) and refresh hourly.
 */

export const BASE_CURRENCY = "COP";

/**
 * 1 unit of TARGET currency = N units of BASE_CURRENCY (COP).
 *
 * These are **fallback / offline** approximations (Q2 2026). At runtime
 * `src/utils/exchangeRates.ts` fetches the LIVE rates from
 * `open.er-api.com` and overwrites this table in place via
 * `applyLiveRates()`. Anything that imports `COP_PER_UNIT` (directly or
 * via the `convertFromBase/convertToBase` helpers) keeps working
 * synchronously — it just transparently reads the freshest numbers.
 */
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
  AED: 1140,
};

/** Timestamp (ms epoch) at which COP_PER_UNIT was last refreshed from
 *  the network. 0 means "still using the bundled fallback table". */
let _ratesUpdatedAt = 0;
/** Source of the currently-loaded table (for UI badges). */
let _ratesSource: "fallback" | "live" | "cache" = "fallback";

/**
 * Overwrite the in-memory rate table. Called by `exchangeRates.ts`
 * after a successful fetch (or when restoring a cached snapshot).
 * Preserves COP=1 and ignores zero/negative values silently.
 */
export function applyLiveRates(
  rates: Record<string, number>,
  source: "live" | "cache" = "live",
  updatedAt: number = Date.now(),
): void {
  for (const [ccy, value] of Object.entries(rates)) {
    if (!Number.isFinite(value) || value <= 0) continue;
    COP_PER_UNIT[ccy] = value;
  }
  COP_PER_UNIT.COP = 1;
  _ratesUpdatedAt = updatedAt;
  _ratesSource = source;
}

export function getRatesUpdatedAt(): number {
  return _ratesUpdatedAt;
}

export function getRatesSource(): "fallback" | "live" | "cache" {
  return _ratesSource;
}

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
  CHF: "CHF ",
  CAD: "$",
  AUD: "$",
  AED: "د.إ ",
};

/** Region = one row in the country / currency picker. */
export interface Region {
  /** Stable id stored in AsyncStorage. */
  id: string;
  /** ISO-3166 alpha-2 country code used by FlagIcon. */
  flagCode: string;
  /** Which UI translation pack to load. */
  langCode: string;
  /** ISO-4217 currency used for display. */
  currency: string;
  /** Country name in its own language (shown in the picker). */
  native: string;
}

export const REGIONS: Region[] = [
  // Default — English speakers first.
  { id: "en-US", flagCode: "US", langCode: "en", currency: "USD", native: "United States" },
  // Spanish LATAM (3 currencies, same UI language)
  { id: "es-CO", flagCode: "CO", langCode: "es", currency: "COP", native: "Colombia" },
  { id: "es-ES", flagCode: "ES", langCode: "es", currency: "EUR", native: "España" },
  { id: "es-MX", flagCode: "MX", langCode: "es", currency: "MXN", native: "México" },
  { id: "es-AR", flagCode: "AR", langCode: "es", currency: "ARS", native: "Argentina" },
  // English (others)
  { id: "en-GB", flagCode: "GB", langCode: "en", currency: "GBP", native: "United Kingdom" },
  { id: "en-CA", flagCode: "CA", langCode: "en", currency: "CAD", native: "Canada" },
  // Western Europe
  { id: "fr-FR", flagCode: "FR", langCode: "fr", currency: "EUR", native: "France" },
  { id: "de-DE", flagCode: "DE", langCode: "de", currency: "EUR", native: "Deutschland" },
  { id: "de-CH", flagCode: "CH", langCode: "de", currency: "CHF", native: "Schweiz" },
  { id: "it-IT", flagCode: "IT", langCode: "it", currency: "EUR", native: "Italia" },
  { id: "pt-PT", flagCode: "PT", langCode: "pt", currency: "EUR", native: "Portugal" },
  { id: "pt-BR", flagCode: "BR", langCode: "pt", currency: "BRL", native: "Brasil" },
  // Middle East (RTL Arabic UI)
  { id: "ar-AE", flagCode: "AE", langCode: "ar", currency: "AED", native: "الإمارات" },
  // Asia
  { id: "ja-JP", flagCode: "JP", langCode: "ja", currency: "JPY", native: "日本" },
  { id: "zh-CN", flagCode: "CN", langCode: "zh", currency: "CNY", native: "中国" },
  { id: "ko-KR", flagCode: "KR", langCode: "ko", currency: "KRW", native: "한국" },
  { id: "ru-RU", flagCode: "RU", langCode: "ru", currency: "RUB", native: "Россия" },
];

// Region used on first launch — keep en-US default so brand-new users
// see the English interface and USD amounts until they pick their country.
export const DEFAULT_REGION_ID = "en-US";

export function regionById(id: string | undefined | null): Region {
  if (!id) return REGIONS[0];
  return REGIONS.find((r) => r.id === id) || REGIONS[0];
}

/** Legacy: map UI language → first matching currency. Used as a fallback by
 *  format helpers when no explicit `currency` argument is provided. */
const LANG_TO_CCY: Record<string, string> = {
  es: "COP",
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

export function currencyForLang(lang: string | undefined | null): string {
  if (!lang) return "USD";
  return LANG_TO_CCY[lang] || "USD";
}

/** Pick the right symbol either from a currency code or — as a legacy
 *  fallback — from a UI language. Prefer passing the currency code. */
export function symbolForCcy(ccy: string | undefined | null): string {
  if (!ccy) return "$";
  return SYMBOL_BY_CCY[ccy] || "$";
}

export function symbolForLang(lang: string | undefined | null): string {
  return symbolForCcy(currencyForLang(lang));
}

/**
 * Convert an amount from BASE (COP) into the given target currency.
 * If the target is the base currency we return the value untouched.
 * Unknown currencies are also returned as-is (safe no-op).
 */
export function convertFromBase(
  amountCop: number,
  langOrCurrency?: string | null
): number {
  const ccy = resolveCurrency(langOrCurrency);
  if (ccy === BASE_CURRENCY) return amountCop;
  const rate = COP_PER_UNIT[ccy];
  if (!rate || rate <= 0) return amountCop;
  return amountCop / rate;
}

export function convertToBase(
  amount: number,
  langOrCurrency?: string | null
): number {
  const ccy = resolveCurrency(langOrCurrency);
  if (ccy === BASE_CURRENCY) return amount;
  const rate = COP_PER_UNIT[ccy];
  if (!rate || rate <= 0) return amount;
  return amount * rate;
}

export function isBaseCurrency(currency: string | undefined | null): boolean {
  return resolveCurrency(currency) === BASE_CURRENCY;
}

/** Back-compat name used by older code paths. */
export function isBaseLang(lang: string | undefined | null): boolean {
  return isBaseCurrency(lang);
}

/** Accept either an ISO-4217 currency code (preferred) or a UI language
 *  string and return the effective currency. Lets call sites migrate
 *  gradually without breaking compilation. */
export function resolveCurrency(input?: string | null): string {
  if (!input) return BASE_CURRENCY;
  if (COP_PER_UNIT[input]) return input;
  return currencyForLang(input);
}
