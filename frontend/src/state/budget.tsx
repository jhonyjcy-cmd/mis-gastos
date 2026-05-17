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
const STORAGE_KEY = "monthly_budget";
const DEFAULT_BUDGET = 500;

type Ctx = {
  budget: number;
  /** Set the budget locally + persist + sync to backend. Returns true on success. */
  saveBudget: (value: number) => Promise<boolean>;
  /** Force a refresh from backend (used by Dashboard on focus). */
  refresh: () => Promise<void>;
};

const BudgetContext = createContext<Ctx | null>(null);

export function BudgetProvider({ children }: { children: ReactNode }) {
  const [budget, setBudget] = useState<number>(DEFAULT_BUDGET);

  // Hydrate from local storage immediately on mount, then sync from backend.
  useEffect(() => {
    (async () => {
      const cached = await storage.getItem<number>(STORAGE_KEY, DEFAULT_BUDGET);
      if (typeof cached === "number" && !isNaN(cached)) {
        setBudget(cached);
      }
      try {
        const r = await fetch(`${BACKEND}/api/budget`);
        const j = await r.json();
        const v = Number(j?.monthly_budget);
        if (!isNaN(v) && v >= 0) {
          setBudget(v);
          storage.setItem(STORAGE_KEY, v);
        }
      } catch {
        // offline / network error — keep cached value
      }
    })();
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`${BACKEND}/api/budget`);
      const j = await r.json();
      const v = Number(j?.monthly_budget);
      if (!isNaN(v) && v >= 0) {
        setBudget(v);
        storage.setItem(STORAGE_KEY, v);
      }
    } catch {
      // ignore
    }
  }, []);

  const saveBudget = useCallback(async (value: number): Promise<boolean> => {
    if (isNaN(value) || value < 0) return false;
    // Optimistic local update so the Dashboard reflects it instantly.
    setBudget(value);
    storage.setItem(STORAGE_KEY, value);
    try {
      const r = await fetch(`${BACKEND}/api/budget`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthly_budget: value }),
      });
      if (!r.ok) throw new Error("backend save failed");
      return true;
    } catch {
      // Backend failed; the local value is kept so the UI still works offline,
      // but we surface the error to the caller.
      return false;
    }
  }, []);

  const value = useMemo<Ctx>(
    () => ({ budget, saveBudget, refresh }),
    [budget, saveBudget, refresh]
  );

  return (
    <BudgetContext.Provider value={value}>{children}</BudgetContext.Provider>
  );
}

export function useBudget(): Ctx {
  const ctx = useContext(BudgetContext);
  if (!ctx) {
    return {
      budget: DEFAULT_BUDGET,
      saveBudget: async () => false,
      refresh: async () => {},
    };
  }
  return ctx;
}
