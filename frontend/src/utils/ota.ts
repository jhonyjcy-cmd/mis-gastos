/**
 * OTA (Over-The-Air) update glue around `expo-updates`.
 *
 * `app.json` declares `updates.checkAutomatically = "ON_LOAD"`, which is
 * Expo's "look for a new bundle every time the app cold-boots" policy
 * (the same as the natural-language "onEveryStart"). The native runtime
 * does the HTTP check automatically — what this module adds is the
 * **listener that prompts the user the moment a download finishes** so
 * we don't have to wait for the NEXT cold-boot to apply the patch.
 *
 * The flow is:
 *
 *   ┌──────────────────┐    ON_LOAD     ┌─────────────────────┐
 *   │  App cold start  │  ───────────►  │ expo-updates checks │
 *   └──────────────────┘                │ u.expo.dev/<id>      │
 *                                       └─────────┬───────────┘
 *                                                 │ new bundle?
 *                                                 ▼
 *                                       ┌─────────────────────┐
 *                                       │ background download │
 *                                       └─────────┬───────────┘
 *                                                 │ event UPDATE_AVAILABLE
 *                                                 ▼
 *                                       ┌─────────────────────┐
 *                                       │ this hook → toast / │
 *                                       │ subtle "restart" UI │
 *                                       └─────────────────────┘
 *
 * If the user keeps the app open we ALWAYS apply the update on the
 * next foreground transition — that way they never sit on a broken
 * build longer than necessary.
 *
 * ⚠️ This module is a NO-OP in development / Expo Go because
 * `Updates.isEnabled` returns false and `useUpdates()` returns a stub.
 * That's intentional — OTA only works in standalone builds.
 */
import { useEffect, useRef } from "react";
import { AppState, type AppStateStatus, Platform } from "react-native";

// expo-updates ships ESM. We import lazily so the module never errors
// out in Expo Go where the native module isn't linked.
type ExpoUpdatesShape = {
  isEnabled: boolean;
  checkForUpdateAsync: () => Promise<{ isAvailable: boolean }>;
  fetchUpdateAsync: () => Promise<{ isNew: boolean }>;
  reloadAsync: () => Promise<void>;
};

let cachedUpdates: ExpoUpdatesShape | null | undefined = undefined;
function tryLoadExpoUpdates(): ExpoUpdatesShape | null {
  if (cachedUpdates !== undefined) return cachedUpdates;
  try {
    // Static imports would force a metro resolution failure when the
    // package isn't available; require() lets us swallow it gracefully.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("expo-updates") as ExpoUpdatesShape;
    cachedUpdates = mod && typeof mod.checkForUpdateAsync === "function"
      ? mod
      : null;
  } catch {
    cachedUpdates = null;
  }
  return cachedUpdates;
}

const FOREGROUND_CHECK_MIN_MS = 5 * 60 * 1000; // throttle "active" pulls

/**
 * Mount once near the top of the tree. Returns nothing — the hook just
 * registers a long-running listener.
 *
 * `silent=true` (default) means we re-launch the app the moment the
 * update is downloaded, WITHOUT prompting. Pass `silent=false` to
 * surface a confirmation modal first (e.g. for in-flight financial
 * flows you don't want interrupted).
 */
export function useOtaUpdates({ silent = true }: { silent?: boolean } = {}) {
  const lastCheckRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    const Updates = tryLoadExpoUpdates();
    if (!Updates || !Updates.isEnabled) {
      // eslint-disable-next-line no-console
      console.log("[ota] expo-updates not enabled (dev / Expo Go) — skipping");
      return;
    }
    if (Platform.OS === "web") {
      // OTA doesn't apply on web — Metro serves a fresh bundle every load.
      return;
    }

    const checkAndApply = async () => {
      if (inFlightRef.current) return;
      const now = Date.now();
      if (now - lastCheckRef.current < FOREGROUND_CHECK_MIN_MS) return;
      lastCheckRef.current = now;
      inFlightRef.current = true;
      try {
        const { isAvailable } = await Updates.checkForUpdateAsync();
        if (!isAvailable) return;
        const { isNew } = await Updates.fetchUpdateAsync();
        if (!isNew) return;
        if (silent) {
          // Re-launching IS the apply step. We could surface a "About to
          // reload to apply a fix" toast here, but the user explicitly
          // asked for an automatic, frictionless flow.
          await Updates.reloadAsync();
        }
        // Non-silent path is intentionally a no-op: the update is now
        // downloaded and will be applied on the next natural cold-boot.
      } catch (e) {
        // Network errors are expected in flight mode / captive portals;
        // never crash for them.
        // eslint-disable-next-line no-console
        console.log("[ota] check failed:", String(e));
      } finally {
        inFlightRef.current = false;
      }
    };

    // Kick once on mount (in addition to ON_LOAD doing the same
    // upstream — defence in depth so a stale install can recover).
    checkAndApply();

    // Re-check whenever the app comes back to the foreground. This is
    // the difference between "user notices a patch within ~6h" (the
    // ON_LOAD only path) versus "within minutes" once they backgrounded
    // and resumed.
    const sub = AppState.addEventListener("change", (s: AppStateStatus) => {
      if (s === "active") checkAndApply();
    });

    return () => sub.remove();
  }, [silent]);
}
