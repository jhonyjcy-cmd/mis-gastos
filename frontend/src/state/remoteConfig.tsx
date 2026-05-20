/**
 * RemoteConfigProvider — the typed bridge between the Firebase JS SDK
 * (services/firebase.ts) and the React component tree.
 *
 * Lifecycle:
 *   1. On mount we read the hard-coded defaults synchronously so the UI
 *      paints instantly with sensible values (no network gate).
 *   2. We then call `refreshRemoteConfig()` in the background. When it
 *      resolves, we snapshot the new values and `setState` so consumers
 *      auto re-render.
 *   3. Every 15 minutes we re-poll. We also re-poll when the app comes
 *      back to the foreground (AppState 'active') so an admin can flip
 *      a flag and see it land within seconds.
 *
 * Every consumer uses the typed helpers (`useFlag`, `useNumber`,
 * `useJSON`) — they NEVER reach into the Firebase SDK directly so we
 * can swap the SDK later without touching the rest of the app.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, type AppStateStatus } from "react-native";
import {
  REMOTE_CONFIG_DEFAULTS,
  refreshRemoteConfig,
  snapshotRemoteConfig,
  type RemoteConfigKey,
} from "@/src/services/firebase";

const FOREGROUND_REFRESH_MIN_MS = 60 * 1000; // throttle "active" pulls
const PERIODIC_REFRESH_MS = 15 * 60 * 1000; // 15 min poll while open

type Snapshot = Record<string, string | number | boolean>;

interface Ctx {
  /** True once we've at least loaded the bundled defaults. */
  ready: boolean;
  /** True when the last successful network refresh actually changed values. */
  isLive: boolean;
  /** ms-epoch of the last successful network refresh (0 if never). */
  lastSyncAt: number;
  /** Force a refresh from the network ignoring the in-process throttle. */
  refresh: () => Promise<void>;
  /** Booleans / numbers — typed accessor with default fallback. */
  flag: (key: RemoteConfigKey) => boolean;
  num: (key: RemoteConfigKey) => number;
  /** Strings come back as-is from the SDK (Remote Config stores everything
   *  as string but `getValue().asString()` coerces booleans/numbers). */
  str: (key: RemoteConfigKey) => string;
  /** JSON-encoded value (e.g. `premium_banner`). Parsed lazily and
   *  cached so consumers don't re-parse on every render. */
  json: <T>(key: RemoteConfigKey) => T;
}

const RemoteConfigContext = createContext<Ctx | null>(null);

/** Project the strongly-typed defaults into a plain snapshot we can use
 *  before the first network roundtrip. */
function defaultSnapshot(): Snapshot {
  const out: Snapshot = {};
  for (const k of Object.keys(REMOTE_CONFIG_DEFAULTS) as Array<RemoteConfigKey>) {
    const v = REMOTE_CONFIG_DEFAULTS[k];
    out[k] = v as string | number | boolean;
  }
  return out;
}

/** Pull the freshest activated values into a flat snapshot the
 *  provider can `setState` on. */
function readSnapshot(): Snapshot {
  const raw = snapshotRemoteConfig();
  const seed = defaultSnapshot();
  if (!raw) return seed;
  const out: Snapshot = { ...seed };
  for (const [k, val] of Object.entries(raw)) {
    try {
      const s = val.asString();
      // Best-effort typing: try boolean/number first, fall back to string.
      if (s === "true") out[k] = true;
      else if (s === "false") out[k] = false;
      else if (/^-?\d+(?:\.\d+)?$/.test(s)) out[k] = Number(s);
      else out[k] = s;
    } catch {
      // ignore — keep the default
    }
  }
  return out;
}

export function RemoteConfigProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>(() => defaultSnapshot());
  const [ready, setReady] = useState(false);
  const [isLive, setIsLive] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState(0);
  const lastForegroundPullRef = useRef(0);
  // Memoised JSON cache so callers reading `json("premium_banner")` on
  // every render don't pay the JSON.parse cost more than once per
  // snapshot.
  const jsonCacheRef = useRef<Map<string, unknown>>(new Map());

  const applySnapshot = () => {
    const next = readSnapshot();
    setSnapshot(next);
    jsonCacheRef.current.clear();
    setReady(true);
  };

  const refresh = async (force = false) => {
    void force;
    const activated = await refreshRemoteConfig();
    applySnapshot();
    setIsLive((prev) => prev || activated);
    setLastSyncAt(Date.now());
  };

  // Mount once: defaults paint, then kick the network fetch.
  useEffect(() => {
    setReady(true); // even on placeholder creds, defaults are valid
    refresh();
    const interval = setInterval(() => {
      refresh();
    }, PERIODIC_REFRESH_MS);
    const sub = AppState.addEventListener("change", (s: AppStateStatus) => {
      if (s !== "active") return;
      const now = Date.now();
      if (now - lastForegroundPullRef.current < FOREGROUND_REFRESH_MIN_MS) return;
      lastForegroundPullRef.current = now;
      refresh();
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      ready,
      isLive,
      lastSyncAt,
      refresh: () => refresh(true),
      flag: (key) => {
        const v = snapshot[key];
        if (typeof v === "boolean") return v;
        if (typeof v === "string") return v === "true";
        if (typeof v === "number") return v !== 0;
        return false;
      },
      num: (key) => {
        const v = snapshot[key];
        if (typeof v === "number") return v;
        if (typeof v === "string") {
          const n = Number(v);
          return Number.isFinite(n) ? n : 0;
        }
        return 0;
      },
      str: (key) => {
        const v = snapshot[key];
        return v == null ? "" : String(v);
      },
      json: <T,>(key: RemoteConfigKey): T => {
        const cache = jsonCacheRef.current;
        if (cache.has(key)) return cache.get(key) as T;
        const raw = snapshot[key];
        if (typeof raw !== "string") {
          // The value was already a primitive — wrap so consumers get a
          // typed object back, mirroring the defaults.
          cache.set(key, raw as unknown);
          return raw as unknown as T;
        }
        try {
          const parsed = JSON.parse(raw) as T;
          cache.set(key, parsed);
          return parsed;
        } catch {
          // Malformed JSON in the console → fall back to defaults.
          const fallback = REMOTE_CONFIG_DEFAULTS[key];
          try {
            const parsedDefault =
              typeof fallback === "string"
                ? (JSON.parse(fallback) as T)
                : (fallback as unknown as T);
            cache.set(key, parsedDefault);
            return parsedDefault;
          } catch {
            return {} as T;
          }
        }
      },
    }),
    [snapshot, ready, isLive, lastSyncAt],
  );

  return (
    <RemoteConfigContext.Provider value={value}>
      {children}
    </RemoteConfigContext.Provider>
  );
}

export function useRemoteConfig(): Ctx {
  const ctx = useContext(RemoteConfigContext);
  if (!ctx) {
    // Safe stub for components rendered outside the provider (e.g.
    // storybook). Returns the bundled defaults so the UI still works.
    const seed = defaultSnapshot();
    return {
      ready: true,
      isLive: false,
      lastSyncAt: 0,
      refresh: async () => {},
      flag: (k) => Boolean(seed[k]),
      num: (k) => Number(seed[k] ?? 0),
      str: (k) => String(seed[k] ?? ""),
      json: <T,>(k: RemoteConfigKey): T => {
        const v = seed[k];
        if (typeof v !== "string") return v as unknown as T;
        try {
          return JSON.parse(v) as T;
        } catch {
          return {} as T;
        }
      },
    };
  }
  return ctx;
}

// ─────────────────────────────────────────────────────────────────────
// Convenience typed hooks — one per documented key. Consumers should
// prefer these over `useRemoteConfig().flag("foo")` so a typo is caught
// at compile time.
// ─────────────────────────────────────────────────────────────────────

export interface PremiumBannerPayload {
  enabled: boolean;
  title: string;
  subtitle: string;
  cta: string;
  url: string;
}

export function usePremiumBanner(): PremiumBannerPayload {
  return useRemoteConfig().json<PremiumBannerPayload>("premium_banner");
}

export function useFeatureFlag(
  key: Extract<
    RemoteConfigKey,
    | "currency_AED_enabled"
    | "currency_RUB_enabled"
    | "voice_dictate_enabled"
    | "sms_parser_enabled"
    | "show_advice_card"
    | "consolidated_view_default"
  >,
): boolean {
  return useRemoteConfig().flag(key);
}
