/**
 * LegalConsentProvider — stores whether the user has accepted the
 * Terms of Service and Privacy Policy on this device.
 *
 * Single-source-of-truth: AsyncStorage key `gastos.legal.accepted.v1`.
 * Bumping the suffix (v1 → v2) is how we force every user to re-accept
 * an updated policy on the next app open.
 *
 * The context is intentionally tiny so consumers don't need to know
 * about storage details — just call `useLegalConsent()` and read /
 * mutate `accepted`.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "gastos.legal.accepted.v1";

type Ctx = {
  /** undefined while still loading from storage; true / false afterwards. */
  accepted: boolean | undefined;
  /** Persist consent and update the in-memory flag. */
  accept: () => Promise<void>;
  /** Clear the consent flag (used by "Delete account & data"). */
  reset: () => Promise<void>;
};

const LegalConsentContext = createContext<Ctx>({
  accepted: undefined,
  accept: async () => undefined,
  reset: async () => undefined,
});

export function LegalConsentProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [accepted, setAccepted] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((v) => {
        if (mounted) setAccepted(v === "1");
      })
      .catch(() => {
        // Storage unreachable — default to "not accepted" so the modal
        // shows; pessimistic is the safe direction for legal flows.
        if (mounted) setAccepted(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const accept = useCallback(async () => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Persistent storage write failed — still flip the in-memory
      // flag so the user isn't blocked from using the app in the
      // current session.
    }
    setAccepted(true);
  }, []);

  const reset = useCallback(async () => {
    try {
      await AsyncStorage.removeItem(STORAGE_KEY);
    } catch {
      /* best-effort */
    }
    setAccepted(false);
  }, []);

  const value = useMemo(
    () => ({ accepted, accept, reset }),
    [accepted, accept, reset]
  );

  return (
    <LegalConsentContext.Provider value={value}>
      {children}
    </LegalConsentContext.Provider>
  );
}

export function useLegalConsent() {
  return useContext(LegalConsentContext);
}
