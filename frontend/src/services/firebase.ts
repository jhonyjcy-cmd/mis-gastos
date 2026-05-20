/**
 * Firebase initialisation + Remote Config bootstrap.
 *
 * We deliberately use the **modular JS SDK (v10)** instead of
 * `@react-native-firebase/*` because:
 *   • It works inside Expo Go without forcing a custom dev-client
 *     rebuild for every Firebase tweak.
 *   • It runs identically on iOS, Android and Web (Metro bundles
 *     the same code path everywhere).
 *   • Remote Config in v10 is a simple XHR poll under the hood — no
 *     native code to link, no Gradle / Pod headaches.
 *
 * The trade-off is that we have to call `fetchAndActivate()` ourselves
 * on a schedule (the SDK doesn't push). That's exactly what
 * `state/remoteConfig.tsx` does: it polls every 15 min in the
 * foreground and re-fetches on app cold-boot.
 *
 * ────────────────────────────────────────────────────────────────────
 * 🔑  CREDENTIALS — REPLACE THE PLACEHOLDERS BEFORE PRODUCTION
 * ────────────────────────────────────────────────────────────────────
 *
 * Firebase Console → ⚙️ Project settings → "Your apps" → Web app
 * Copy the `firebaseConfig` object and paste the 7 values below.
 * If you want to keep the secrets out of git, move them into
 * `frontend/.env` and read with `process.env.EXPO_PUBLIC_FIREBASE_*`.
 */
import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  getRemoteConfig,
  fetchAndActivate,
  getAll,
  setDefaults,
  type RemoteConfig,
  type Value,
} from "firebase/remote-config";

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

/**
 * Default placeholder credentials. The app boots and renders with the
 * hard-coded defaults in `REMOTE_CONFIG_DEFAULTS` until these are
 * populated — that way nothing breaks while you're still wiring
 * Firebase up. Once you paste the real values, Remote Config kicks in
 * transparently on the next foreground refresh.
 */
export const FIREBASE_CONFIG: FirebaseClientConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "<PASTE_FIREBASE_API_KEY_HERE>",
  authDomain:
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || "<PASTE_FIREBASE_AUTH_DOMAIN_HERE>",
  projectId:
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || "<PASTE_FIREBASE_PROJECT_ID_HERE>",
  storageBucket:
    process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    "<PASTE_FIREBASE_STORAGE_BUCKET_HERE>",
  messagingSenderId:
    process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ||
    "<PASTE_FIREBASE_MESSAGING_SENDER_ID_HERE>",
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || "<PASTE_FIREBASE_APP_ID_HERE>",
  measurementId: process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID || undefined,
};

/**
 * Hard-coded baseline values that ship in the bundle. They serve THREE
 * purposes:
 *   1. The app has a sane UI on the very first launch (no network
 *      latency before the user can see the banner / pricing).
 *   2. Offline mode keeps working — Remote Config falls back to these
 *      whenever the network is unreachable.
 *   3. Type-safety: every consumer reads a known key and we know the
 *      expected shape.
 *
 * Whenever you add a new Remote Config key, ALSO add its default
 * here — otherwise the typed accessors below will silently return
 * empty strings and the UI will degrade.
 */
export const REMOTE_CONFIG_DEFAULTS = {
  // ── Premium banner shown at the top of the dashboard. ─────────────
  // The whole payload is encoded as JSON so Firebase Remote Config
  // can deliver structured copy without us needing one key per field.
  premium_banner: JSON.stringify({
    enabled: false,
    title: "Plan Pro 30% off",
    subtitle: "Solo este mes",
    cta: "Suscribirse",
    url: "",
  }),

  // ── Currency feature flags ────────────────────────────────────────
  // Hide an entire ISO-4217 from the region picker if a regulator
  // / FX provider goes down. We default to "enabled" so an empty /
  // misconfigured Remote Config never crashes existing users.
  currency_AED_enabled: true,
  currency_RUB_enabled: true,

  // ── Tool flags ────────────────────────────────────────────────────
  voice_dictate_enabled: true,
  sms_parser_enabled: true,

  // ── Experiments / A-B ─────────────────────────────────────────────
  show_advice_card: true,
  consolidated_view_default: false,
} as const;

export type RemoteConfigDefaults = typeof REMOTE_CONFIG_DEFAULTS;
export type RemoteConfigKey = keyof RemoteConfigDefaults;

/**
 * Mark the Firebase init as best-effort: if the placeholder credentials
 * are still in place, we DO NOT call `initializeApp` because it would
 * throw an "invalid-api-key" error inside the Firebase SDK. Instead we
 * surface this as `ready=false` and the rest of the app falls through
 * to the hard-coded defaults transparently.
 */
function credentialsLookReal(cfg: FirebaseClientConfig): boolean {
  return (
    !!cfg.apiKey &&
    !cfg.apiKey.startsWith("<PASTE") &&
    !!cfg.projectId &&
    !cfg.projectId.startsWith("<PASTE")
  );
}

let _app: FirebaseApp | null = null;
let _rc: RemoteConfig | null = null;
let _initError: string | null = null;

/** Lazily initialise Firebase + Remote Config. Idempotent. */
export function initFirebase(): {
  ready: boolean;
  rc: RemoteConfig | null;
  reason?: string;
} {
  if (_rc) return { ready: true, rc: _rc };
  if (_initError) return { ready: false, rc: null, reason: _initError };
  if (!credentialsLookReal(FIREBASE_CONFIG)) {
    _initError =
      "Firebase credentials are still placeholders — using bundled defaults.";
    // eslint-disable-next-line no-console
    console.log("[firebase] " + _initError);
    return { ready: false, rc: null, reason: _initError };
  }
  try {
    _app = initializeApp(FIREBASE_CONFIG);
    _rc = getRemoteConfig(_app);
    // 15 min minimum between fetches — Firebase's free tier rate-limits
    // anything faster. The hourly free quota is generous (5/hour/client)
    // but burning fetches on every render would still get us throttled.
    _rc.settings.minimumFetchIntervalMillis = 15 * 60 * 1000;
    _rc.settings.fetchTimeoutMillis = 30 * 1000;
    // The defaults must be set BEFORE the first activate so that
    // `getValue()` always returns something useful even if the network
    // is dead.
    setDefaults(_rc, REMOTE_CONFIG_DEFAULTS as Record<string, string | number | boolean>);
    return { ready: true, rc: _rc };
  } catch (e) {
    _initError = String((e as Error)?.message || e);
    // eslint-disable-next-line no-console
    console.log("[firebase] init failed:", _initError);
    return { ready: false, rc: null, reason: _initError };
  }
}

/**
 * Pull the freshest values from the Remote Config server and activate
 * them. Resolves to `true` when new values were applied, `false` when
 * the cached snapshot is still up-to-date or we're running on
 * placeholder credentials.
 */
export async function refreshRemoteConfig(): Promise<boolean> {
  const { ready, rc } = initFirebase();
  if (!ready || !rc) return false;
  try {
    const activated = await fetchAndActivate(rc);
    return activated;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.log("[firebase] fetchAndActivate error:", String(e));
    return false;
  }
}

/**
 * Read EVERY value currently held by Remote Config (defaults + live).
 * Returns a plain object keyed by the same names as
 * REMOTE_CONFIG_DEFAULTS, so consumers can treat it as a snapshot.
 */
export function snapshotRemoteConfig(): Record<string, Value> | null {
  const { ready, rc } = initFirebase();
  if (!ready || !rc) return null;
  try {
    return getAll(rc);
  } catch {
    return null;
  }
}
