/**
 * Live currency exchange rates.
 *
 * Source: https://open.er-api.com  — free, no API key, 1500+ pairs
 * (including COP, ARS, RUB, AED — which our base needs but which the
 * frankfurter.app endpoint does NOT cover).
 *
 * Strategy:
 *   1. On boot, restore the cached snapshot from AsyncStorage (instant,
 *      offline-safe) and `applyLiveRates(...)` it into the synchronous
 *      `COP_PER_UNIT` table so every component reads fresh numbers.
 *   2. If the cache is older than 6 h or missing, fetch in the
 *      background; on success, persist + apply.
 *   3. Any failure falls back silently to the bundled fallback table —
 *      the UI never crashes because of a flaky network.
 *
 * Why USD as the request base? open.er-api.com only accepts ISO-4217
 * base codes; USD has the broadest precision and avoids the "rebase by
 * COP" rounding error you would otherwise propagate.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  COP_PER_UNIT,
  applyLiveRates,
  BASE_CURRENCY,
} from "@/src/utils/currency";

const CACHE_KEY = "fx.rates.v1";
const TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const ENDPOINT = "https://open.er-api.com/v6/latest/USD";

/** Currencies the app currently knows about — we ONLY persist these to
 *  keep the AsyncStorage payload small and predictable. */
const SUPPORTED = [
  "COP",
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "BRL",
  "MXN",
  "ARS",
  "CNY",
  "KRW",
  "RUB",
  "INR",
  "CHF",
  "CAD",
  "AUD",
  "AED",
];

interface CachedSnapshot {
  /** ms epoch when these rates were fetched from open.er-api.com. */
  updatedAt: number;
  /** "1 unit of CCY = N COP", mirroring COP_PER_UNIT. */
  copPerUnit: Record<string, number>;
}

/**
 * Convert the raw "USD-base" response from open.er-api.com into our
 * COP-base table. Response shape: `{ rates: { COP: 4180.5, EUR: 0.92, ... } }`
 *
 * Math: 1 USD = rates[XXX] XXX → 1 XXX = rates.COP / rates[XXX] COP.
 */
function usdBaseToCopBase(rates: Record<string, number>): Record<string, number> {
  const usdToCop = rates.COP;
  if (!usdToCop || !Number.isFinite(usdToCop) || usdToCop <= 0) {
    throw new Error("Missing or invalid COP rate in upstream payload");
  }
  const out: Record<string, number> = { COP: 1 };
  for (const ccy of SUPPORTED) {
    if (ccy === "COP") continue;
    const usdToCcy = rates[ccy];
    if (!usdToCcy || !Number.isFinite(usdToCcy) || usdToCcy <= 0) continue;
    // 1 XXX = (1 USD / rates[XXX]) USD * rates.COP COP = rates.COP / rates[XXX]
    out[ccy] = usdToCop / usdToCcy;
  }
  return out;
}

async function readCache(): Promise<CachedSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSnapshot;
    if (
      !parsed ||
      typeof parsed.updatedAt !== "number" ||
      !parsed.copPerUnit ||
      typeof parsed.copPerUnit !== "object"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function writeCache(snapshot: CachedSnapshot): Promise<void> {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Best-effort: storage failures don't break the app.
  }
}

/** Fetch from the upstream API with a short hard timeout so a flaky
 *  network never blocks app boot. */
async function fetchRemote(): Promise<Record<string, number>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(ENDPOINT, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      result?: string;
      rates?: Record<string, number>;
    };
    if (data?.result !== "success" || !data.rates) {
      throw new Error("Upstream payload missing 'rates'");
    }
    return usdBaseToCopBase(data.rates);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * PUBLIC. Hydrate `COP_PER_UNIT` from cache (instant) and, in the
 * background, refresh from network if the cache is stale.
 *
 * Safe to call multiple times — it just no-ops after the first refresh
 * inside the TTL window.
 */
export async function loadLiveRates(): Promise<void> {
  // 1) Cache replay — keeps the UI responsive even on a cold offline boot.
  const cached = await readCache();
  if (cached) {
    applyLiveRates(cached.copPerUnit, "cache", cached.updatedAt);
  }

  // 2) Refresh from the network if cache is missing or stale.
  const isStale =
    !cached || Date.now() - cached.updatedAt > TTL_MS;
  if (!isStale) return;

  try {
    const fresh = await fetchRemote();
    applyLiveRates(fresh, "live");
    await writeCache({ updatedAt: Date.now(), copPerUnit: fresh });
    // eslint-disable-next-line no-console
    console.log(
      "[fx] live rates applied",
      Object.keys(fresh).length,
      "currencies, base=",
      BASE_CURRENCY,
      "USD=",
      fresh.USD?.toFixed(2),
    );
  } catch (e) {
    // Network failure: keep whichever table we already have (cache or
    // bundled fallback). NEVER throw — currency UI must keep working.
    // eslint-disable-next-line no-console
    console.log("[fx] live refresh failed, using fallback/cache:", String(e));
  }
}

/** Manually trigger a refresh ignoring the TTL — used by the Settings
 *  screen's "Update rates" action so the user can force-sync. */
export async function forceRefreshLiveRates(): Promise<boolean> {
  try {
    const fresh = await fetchRemote();
    applyLiveRates(fresh, "live");
    await writeCache({ updatedAt: Date.now(), copPerUnit: fresh });
    return true;
  } catch {
    return false;
  }
}

/** Diagnostic — what's currently in the in-memory table. */
export function snapshotCurrentRates(): Record<string, number> {
  return { ...COP_PER_UNIT };
}
