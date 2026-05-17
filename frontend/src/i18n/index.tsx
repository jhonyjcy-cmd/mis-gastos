import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import * as Localization from "expo-localization";
import { storage } from "@/src/utils/storage";

export type Lang = "es" | "en";

const SUPPORTED: Lang[] = ["es", "en"];

function detectDeviceLang(): Lang {
  try {
    const locales = Localization.getLocales?.() ?? [];
    for (const l of locales) {
      const code = (l.languageCode || "").toLowerCase();
      if (SUPPORTED.includes(code as Lang)) return code as Lang;
    }
  } catch {
    // ignore
  }
  return "en";
}

const DICT = {
  es: {
    greeting: "Hola",
    appTitle: "Mis Gastos",
    budgetLabel: "PRESUPUESTO MENSUAL",
    pctSuffix: "%",
    remaining: "Restante",
    recentTitle: "Gastos Recientes",
    emptyList: "Aún no hay gastos. Toca el botón + para agregar el primero.",
    settingsTitle: "Ajustes",
    monthlyBudget: "PRESUPUESTO MENSUAL",
    budgetHelper:
      "Define cuánto puedes gastar al mes. La barra de progreso cambiará de color al acercarte al límite.",
    save: "Guardar",
    saveChanges: "Guardar cambios",
    cancel: "Cancelar",
    delete: "Eliminar",
    invalidValue: "Valor inválido",
    enterPositive: "Ingresa un número positivo.",
    errorTitle: "Error",
    saveError: "No se pudo guardar.",
    deleteError: "No se pudo eliminar el gasto. Intenta de nuevo.",
    deleteGasto: "Eliminar gasto",
    confirmDelete: (m: string, n: number) =>
      `¿Seguro que quieres eliminar el gasto de ${m} ($${n.toFixed(2)})?`,
    permRequired: "Permiso requerido",
    permGalleryMsg:
      "Necesitamos acceso a tu galería para leer la captura.",
    retry: "Reintentar",
    couldNotReadImage: "No se pudo leer la imagen.",
    loadingTitle: "La IA está leyendo tu captura...",
    loadingSub: "Extrayendo monto, comercio y categoría",
    receiptSaved: "¡Gasto registrado!",
    merchant: "Comercio",
    category: "Categoría",
    date: "Fecha",
    amount: "Monto",
    oopsError: "Ups, algo salió mal",
    backToDashboard: "Volver al Dashboard",
    noImage: "No se recibió ninguna imagen.",
    aiError: "Error procesando la imagen.",
    editGasto: "Editar Gasto",
    merchantLabel: "COMERCIO",
    amountLabel: "MONTO",
    categoryLabel: "CATEGORÍA",
    dateLabel: "FECHA (YYYY-MM-DD)",
    invalidMerchant: "Comercio inválido",
    merchantEmpty: "El comercio no puede estar vacío.",
    invalidDate: "Fecha inválida",
    dateFormat: "Usa el formato YYYY-MM-DD.",
    invalidAmount: "Monto inválido",
    langName: "Español",
    categories: {
      Comida: "Comida",
      Transporte: "Transporte",
      Compras: "Compras",
      Entretenimiento: "Entretenimiento",
      Servicios: "Servicios",
      Salud: "Salud",
      Educacion: "Educación",
      Hogar: "Hogar",
      Viajes: "Viajes",
      Otros: "Otros",
    } as Record<string, string>,
  },
  en: {
    greeting: "Hello",
    appTitle: "My Expenses",
    budgetLabel: "MONTHLY BUDGET",
    pctSuffix: "%",
    remaining: "Remaining",
    recentTitle: "Recent Expenses",
    emptyList: "No expenses yet. Tap the + button to add the first one.",
    settingsTitle: "Settings",
    monthlyBudget: "MONTHLY BUDGET",
    budgetHelper:
      "Set how much you can spend per month. The progress bar will change color as you approach the limit.",
    save: "Save",
    saveChanges: "Save changes",
    cancel: "Cancel",
    delete: "Delete",
    invalidValue: "Invalid value",
    enterPositive: "Enter a positive number.",
    errorTitle: "Error",
    saveError: "Could not save.",
    deleteError: "Could not delete the expense. Try again.",
    deleteGasto: "Delete expense",
    confirmDelete: (m: string, n: number) =>
      `Are you sure you want to delete the expense from ${m} ($${n.toFixed(2)})?`,
    permRequired: "Permission required",
    permGalleryMsg: "We need access to your gallery to read the screenshot.",
    retry: "Retry",
    couldNotReadImage: "Could not read the image.",
    loadingTitle: "AI is reading your screenshot...",
    loadingSub: "Extracting amount, merchant and category",
    receiptSaved: "Expense saved!",
    merchant: "Merchant",
    category: "Category",
    date: "Date",
    amount: "Amount",
    oopsError: "Oops, something went wrong",
    backToDashboard: "Back to Dashboard",
    noImage: "No image received.",
    aiError: "Error processing the image.",
    editGasto: "Edit Expense",
    merchantLabel: "MERCHANT",
    amountLabel: "AMOUNT",
    categoryLabel: "CATEGORY",
    dateLabel: "DATE (YYYY-MM-DD)",
    invalidMerchant: "Invalid merchant",
    merchantEmpty: "Merchant cannot be empty.",
    invalidDate: "Invalid date",
    dateFormat: "Use the format YYYY-MM-DD.",
    invalidAmount: "Invalid amount",
    langName: "English",
    categories: {
      Comida: "Food",
      Transporte: "Transport",
      Compras: "Shopping",
      Entretenimiento: "Entertainment",
      Servicios: "Services",
      Salud: "Health",
      Educacion: "Education",
      Hogar: "Home",
      Viajes: "Travel",
      Otros: "Others",
    } as Record<string, string>,
  },
} as const;

export type Translations = typeof DICT.es;

type Ctx = {
  lang: Lang;
  t: Translations;
  toggle: () => void;
  setLang: (l: Lang) => void;
  catLabel: (c: string) => string;
};

const I18nContext = createContext<Ctx | null>(null);
const STORAGE_KEY = "app_lang";

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("es");

  useEffect(() => {
    (async () => {
      const saved = await storage.getItem<string>(STORAGE_KEY, "es");
      if (saved === "en" || saved === "es") setLangState(saved);
    })();
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    storage.setItem(STORAGE_KEY, l);
  }, []);

  const toggle = useCallback(() => {
    setLangState((prev) => {
      const next: Lang = prev === "es" ? "en" : "es";
      storage.setItem(STORAGE_KEY, next);
      return next;
    });
  }, []);

  const value = useMemo<Ctx>(() => {
    const t = DICT[lang];
    return {
      lang,
      t,
      toggle,
      setLang,
      catLabel: (c: string) => t.categories[c] ?? c,
    };
  }, [lang, toggle, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): Ctx {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    // Fallback for screens rendered outside provider (shouldn't happen)
    const t = DICT.es;
    return {
      lang: "es",
      t,
      toggle: () => {},
      setLang: () => {},
      catLabel: (c: string) => t.categories[c] ?? c,
    };
  }
  return ctx;
}
