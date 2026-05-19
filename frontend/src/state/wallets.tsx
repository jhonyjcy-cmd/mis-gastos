/**
 * WalletsContext — the single source of truth for the user's multi-currency
 * wallet list, the currently focused wallet, and the "view mode" toggle on
 * the Dashboard (separated vs consolidated).
 *
 * Storage strategy:
 *   • Wallets themselves live on the backend (MongoDB) and are fetched on
 *     mount + refresh. We mirror them in AsyncStorage so the app boots
 *     instantly with a sensible UI even before the network call returns.
 *   • The "view mode" and "active wallet id" are pure UI state, persisted
 *     locally so the user's preference survives app restarts.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { storage } from "@/src/utils/storage";

const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;
const CACHE_KEY = "wallets.list.v1";
const MODE_KEY = "wallets.view_mode.v1";
const ACTIVE_KEY = "wallets.active_id.v1";

export type ViewMode = "separated" | "consolidated";

export interface Wallet {
  id: string;
  name: string;
  currency: string;
  color: string;
  icon: string;
  is_default: boolean;
  created_at?: string;
  /** Server-computed spend totals for the current month, in the wallet's
   *  own currency. Always present in /api/wallets responses. */
  spent_month?: number;
  transactions?: number;
}

interface Ctx {
  wallets: Wallet[];
  activeId: string | null;
  setActiveId: (id: string) => void;
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  loading: boolean;
  /** Force a refresh from backend. */
  refresh: () => Promise<void>;
  /** Create a new wallet and refresh. Returns the new wallet on success. */
  createWallet: (
    name: string,
    currency: string,
    isDefault?: boolean,
  ) => Promise<Wallet | null>;
  /** Delete a wallet (will fail server-side if it has linked gastos). */
  deleteWallet: (id: string) => Promise<{ ok: boolean; message?: string }>;
  /** Promote a wallet to be the new default. */
  setDefaultWallet: (id: string) => Promise<boolean>;
  /** Lookup helper. */
  walletByCurrency: (ccy: string) => Wallet | undefined;
  /** Lookup helper. */
  walletById: (id: string | null | undefined) => Wallet | undefined;
}

const WalletsContext = createContext<Ctx | null>(null);

export function WalletsProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [activeId, _setActiveId] = useState<string | null>(null);
  const [mode, _setMode] = useState<ViewMode>("separated");
  const [loading, setLoading] = useState(true);

  // Hydrate from cache + persisted UI state immediately on mount.
  useEffect(() => {
    (async () => {
      const cached = await storage.getItem<Wallet[]>(CACHE_KEY, []);
      if (Array.isArray(cached) && cached.length) {
        setWallets(cached);
      }
      const cachedMode = await storage.getItem<ViewMode>(MODE_KEY, "separated");
      if (cachedMode === "separated" || cachedMode === "consolidated") {
        _setMode(cachedMode);
      }
      const cachedActive = await storage.getItem<string>(ACTIVE_KEY, "");
      if (cachedActive && typeof cachedActive === "string") {
        _setActiveId(cachedActive);
      }
      // Fire the real refresh — non-blocking for first paint.
      await refresh();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`${BACKEND}/api/wallets`);
      if (!r.ok) throw new Error("status " + r.status);
      const j = await r.json();
      const list = (j?.wallets || []) as Wallet[];
      setWallets(list);
      storage.setItem(CACHE_KEY, list);
      // Pin a sensible active wallet if the previous selection is gone.
      _setActiveId((prev) => {
        if (prev && list.some((w) => w.id === prev)) return prev;
        const def = list.find((w) => w.is_default) || list[0];
        return def?.id ?? null;
      });
    } catch (e) {
      // offline — keep cache
      // eslint-disable-next-line no-console
      console.log("[wallets] refresh failed:", String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const setActiveId = useCallback((id: string) => {
    _setActiveId(id);
    storage.setItem(ACTIVE_KEY, id);
  }, []);

  const setMode = useCallback((m: ViewMode) => {
    _setMode(m);
    storage.setItem(MODE_KEY, m);
  }, []);

  const createWallet = useCallback(
    async (
      name: string,
      currency: string,
      isDefault: boolean = false,
    ): Promise<Wallet | null> => {
      try {
        const r = await fetch(`${BACKEND}/api/wallets`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, currency, is_default: isDefault }),
        });
        if (!r.ok) return null;
        const j = await r.json();
        await refresh();
        return (j?.wallet as Wallet) || null;
      } catch {
        return null;
      }
    },
    [refresh],
  );

  const deleteWallet = useCallback(
    async (id: string): Promise<{ ok: boolean; message?: string }> => {
      try {
        const r = await fetch(`${BACKEND}/api/wallets/${id}`, {
          method: "DELETE",
        });
        if (!r.ok) {
          let detail = "";
          try {
            const j = await r.json();
            detail = j?.detail || "";
          } catch {
            // ignore
          }
          return { ok: false, message: detail || `HTTP ${r.status}` };
        }
        await refresh();
        return { ok: true };
      } catch (e) {
        return { ok: false, message: String(e) };
      }
    },
    [refresh],
  );

  const setDefaultWallet = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const r = await fetch(`${BACKEND}/api/wallets/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_default: true }),
        });
        if (!r.ok) return false;
        await refresh();
        return true;
      } catch {
        return false;
      }
    },
    [refresh],
  );

  const walletByCurrency = useCallback(
    (ccy: string): Wallet | undefined => {
      const target = (ccy || "").toUpperCase();
      return wallets.find((w) => w.currency.toUpperCase() === target);
    },
    [wallets],
  );

  const walletById = useCallback(
    (id: string | null | undefined): Wallet | undefined => {
      if (!id) return undefined;
      return wallets.find((w) => w.id === id);
    },
    [wallets],
  );

  const value = useMemo<Ctx>(
    () => ({
      wallets,
      activeId,
      setActiveId,
      mode,
      setMode,
      loading,
      refresh,
      createWallet,
      deleteWallet,
      setDefaultWallet,
      walletByCurrency,
      walletById,
    }),
    [
      wallets,
      activeId,
      setActiveId,
      mode,
      setMode,
      loading,
      refresh,
      createWallet,
      deleteWallet,
      setDefaultWallet,
      walletByCurrency,
      walletById,
    ],
  );

  return (
    <WalletsContext.Provider value={value}>{children}</WalletsContext.Provider>
  );
}

export function useWallets(): Ctx {
  const ctx = useContext(WalletsContext);
  if (!ctx) {
    // Safe stub — keeps render paths working when used outside the provider
    // (e.g. unit tests).
    return {
      wallets: [],
      activeId: null,
      setActiveId: () => {},
      mode: "separated",
      setMode: () => {},
      loading: true,
      refresh: async () => {},
      createWallet: async () => null,
      deleteWallet: async () => ({ ok: false }),
      setDefaultWallet: async () => false,
      walletByCurrency: () => undefined,
      walletById: () => undefined,
    };
  }
  return ctx;
}
