import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { I18nManager } from "react-native";
import * as Localization from "expo-localization";
import { storage } from "@/src/utils/storage";
import {
  REGIONS,
  DEFAULT_REGION_ID,
  regionById,
  type Region,
} from "@/src/utils/currency";

export type Lang =
  | "es"
  | "en"
  | "fr"
  | "de"
  | "pt"
  | "it"
  | "ja"
  | "zh"
  | "ko"
  | "ru"
  | "ar";

export const SUPPORTED_LANGS: Lang[] = [
  "en",
  "es",
  "fr",
  "de",
  "pt",
  "it",
  "ja",
  "zh",
  "ko",
  "ru",
  "ar",
];

export const LANG_LABEL: Record<Lang, { native: string; flag: string }> = {
  es: { native: "Español", flag: "🇪🇸" },
  en: { native: "English", flag: "🇺🇸" },
  fr: { native: "Français", flag: "🇫🇷" },
  de: { native: "Deutsch", flag: "🇩🇪" },
  pt: { native: "Português", flag: "🇵🇹" },
  it: { native: "Italiano", flag: "🇮🇹" },
  ja: { native: "日本語", flag: "🇯🇵" },
  zh: { native: "中文", flag: "🇨🇳" },
  ko: { native: "한국어", flag: "🇰🇷" },
  ru: { native: "Русский", flag: "🇷🇺" },
  ar: { native: "العربية", flag: "🇦🇪" },
};

// Canonical category keys (also the English labels).
// LLM returns translated values; these keys are used by the edit-screen chips.
export const CATEGORY_KEYS = [
  "Food",
  "Transport",
  "Shopping",
  "Entertainment",
  "Services",
  "Health",
  "Education",
  "Home",
  "Travel",
  "Others",
] as const;

const CAT: Record<Lang, Record<string, string>> = {
  en: {
    Food: "Food",
    Transport: "Transport",
    Shopping: "Shopping",
    Entertainment: "Entertainment",
    Services: "Services",
    Health: "Health",
    Education: "Education",
    Home: "Home",
    Travel: "Travel",
    Others: "Others",
  },
  es: {
    Food: "Comida",
    Transport: "Transporte",
    Shopping: "Compras",
    Entertainment: "Entretenimiento",
    Services: "Servicios",
    Health: "Salud",
    Education: "Educación",
    Home: "Hogar",
    Travel: "Viajes",
    Others: "Otros",
    // Backwards compatibility with old DB rows (Spanish keys)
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
  },
  fr: {
    Food: "Alimentation",
    Transport: "Transport",
    Shopping: "Achats",
    Entertainment: "Loisirs",
    Services: "Services",
    Health: "Santé",
    Education: "Éducation",
    Home: "Maison",
    Travel: "Voyages",
    Others: "Autres",
  },
  de: {
    Food: "Essen",
    Transport: "Transport",
    Shopping: "Einkaufen",
    Entertainment: "Unterhaltung",
    Services: "Dienstleistungen",
    Health: "Gesundheit",
    Education: "Bildung",
    Home: "Zuhause",
    Travel: "Reisen",
    Others: "Sonstiges",
  },
  pt: {
    Food: "Comida",
    Transport: "Transporte",
    Shopping: "Compras",
    Entertainment: "Entretenimento",
    Services: "Serviços",
    Health: "Saúde",
    Education: "Educação",
    Home: "Casa",
    Travel: "Viagens",
    Others: "Outros",
  },
  it: {
    Food: "Cibo",
    Transport: "Trasporto",
    Shopping: "Shopping",
    Entertainment: "Intrattenimento",
    Services: "Servizi",
    Health: "Salute",
    Education: "Istruzione",
    Home: "Casa",
    Travel: "Viaggi",
    Others: "Altri",
  },
  ja: {
    Food: "食事",
    Transport: "交通",
    Shopping: "買い物",
    Entertainment: "娯楽",
    Services: "サービス",
    Health: "健康",
    Education: "教育",
    Home: "家庭",
    Travel: "旅行",
    Others: "その他",
  },
  zh: {
    Food: "餐饮",
    Transport: "交通",
    Shopping: "购物",
    Entertainment: "娱乐",
    Services: "服务",
    Health: "健康",
    Education: "教育",
    Home: "家居",
    Travel: "旅行",
    Others: "其他",
  },
  ko: {
    Food: "식사",
    Transport: "교통",
    Shopping: "쇼핑",
    Entertainment: "엔터테인먼트",
    Services: "서비스",
    Health: "건강",
    Education: "교육",
    Home: "가정",
    Travel: "여행",
    Others: "기타",
  },
  ru: {
    Food: "Еда",
    Transport: "Транспорт",
    Shopping: "Покупки",
    Entertainment: "Развлечения",
    Services: "Услуги",
    Health: "Здоровье",
    Education: "Образование",
    Home: "Дом",
    Travel: "Путешествия",
    Others: "Прочее",
  },
  ar: {
    Food: "طعام",
    Transport: "نقل",
    Shopping: "تسوق",
    Entertainment: "ترفيه",
    Services: "خدمات",
    Health: "صحة",
    Education: "تعليم",
    Home: "منزل",
    Travel: "سفر",
    Others: "أخرى",
  },
};

type Pack = {
  greeting: string;
  appTitle: string;
  budgetLabel: string;
  remaining: string;
  recentTitle: string;
  emptyList: string;
  settingsTitle: string;
  monthlyBudget: string;
  budgetHelper: string;
  save: string;
  saveChanges: string;
  cancel: string;
  delete: string;
  invalidValue: string;
  enterPositive: string;
  errorTitle: string;
  saveError: string;
  deleteError: string;
  deleteGasto: string;
  confirmDelete: (m: string, n: number, lang?: string) => string;
  permRequired: string;
  permGalleryMsg: string;
  permCameraMsg: string;
  retry: string;
  couldNotReadImage: string;
  addReceipt: string;
  chooseSource: string;
  takePhoto: string;
  fromGallery: string;
  loadingTitle: string;
  loadingSub: string;
  receiptSaved: string;
  merchant: string;
  category: string;
  date: string;
  amount: string;
  oopsError: string;
  backToDashboard: string;
  noImage: string;
  aiError: string;
  editGasto: string;
  merchantLabel: string;
  amountLabel: string;
  categoryLabel: string;
  dateLabel: string;
  invalidMerchant: string;
  merchantEmpty: string;
  invalidDate: string;
  dateFormat: string;
  invalidAmount: string;
  selectLanguage: string;
  byCategory: string;
  allMonths: string;
  exportCsv: string;
  exportError: string;
  exportShareTitle: string;
  noDataToExport: string;
  exportTitle: string;
  exportSubtitle: string;
  exportHint: string;
  castTitle: string;
  castSubtitle: string;
  castStep1: string;
  castStep2iOS: string;
  castStep2Android: string;
  castGotIt: string;
};

const PACKS: Record<Lang, Pack> = {
  en: {
    greeting: "Hello",
    appTitle: "My Expenses",
    budgetLabel: "MONTHLY BUDGET",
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
    confirmDelete: (m, n, _lang) =>
      `Are you sure you want to delete the expense from ${m} (${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}${n.toFixed(2)})?`,
    permRequired: "Permission required",
    permGalleryMsg: "We need access to your gallery to read the screenshot.",
    permCameraMsg: "We need camera access to take photos.",
    addReceipt: "Add receipt",
    chooseSource: "How do you want to add it?",
    takePhoto: "Take photo",
    fromGallery: "From gallery",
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
    selectLanguage: "Select language",
    byCategory: "By category",
    allMonths: "All time",
    exportCsv: "Export to CSV",
    exportError: "Could not export the file.",
    exportShareTitle: "My Expenses Export",
    noDataToExport: "No expenses to export yet.",
    exportTitle: "Universal Finance CSV",
    exportSubtitle: "Compatible with Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint and any spreadsheet or accounting platform.",
    exportHint: "Columns: Date, Merchant, Category, Amount, Currency.",
    castTitle: "Cast to TV",
    castSubtitle: "Mirror the dashboard, charts and expense list to your Smart TV using your phone's native screen mirroring.",
    castStep1: "Make sure the TV and the phone are on the same Wi-Fi.",
    castStep2iOS: "iOS · Open Control Center → tap \"Screen Mirroring\" → choose your Apple TV / AirPlay device.",
    castStep2Android: "Android · Open Quick Settings → tap \"Cast\" or \"Screen Cast\" → choose your Chromecast / Google TV.",
    castGotIt: "Got it",
  },
  es: {
    greeting: "Hola",
    appTitle: "Mis Gastos",
    budgetLabel: "PRESUPUESTO MENSUAL",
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
    confirmDelete: (m, n, _lang) =>
      `¿Seguro que quieres eliminar el gasto de ${m} (${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}${n.toFixed(2)})?`,
    permRequired: "Permiso requerido",
    permGalleryMsg: "Necesitamos acceso a tu galería para leer la captura.",
    permCameraMsg: "Necesitamos permiso de cámara para tomar fotos.",
    addReceipt: "Añadir recibo",
    chooseSource: "¿Cómo quieres añadirlo?",
    takePhoto: "Tomar Foto",
    fromGallery: "Subir de la Galería",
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
    selectLanguage: "Selecciona idioma",
    byCategory: "Por categoría",
    allMonths: "Todo el tiempo",
    exportCsv: "Exportar a CSV",
    exportError: "No se pudo exportar el archivo.",
    exportShareTitle: "Exportación de Mis Gastos",
    noDataToExport: "Aún no hay gastos para exportar.",
    exportTitle: "CSV Universal de Finanzas",
    exportSubtitle: "Compatible con Microsoft Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint y cualquier plataforma de contabilidad o finanzas.",
    exportHint: "Columnas: Fecha, Comercio, Categoría, Monto, Moneda.",
    castTitle: "Transmitir a TV",
    castSubtitle: "Proyecta el panel, los gráficos y la lista de gastos en tu Smart TV usando la transmisión nativa del teléfono.",
    castStep1: "Asegúrate de que la TV y el teléfono estén en la misma red Wi-Fi.",
    castStep2iOS: "iOS · Abre el Centro de Control → toca \"Duplicar pantalla\" → elige tu Apple TV / dispositivo AirPlay.",
    castStep2Android: "Android · Abre los Ajustes rápidos → toca \"Transmitir\" → elige tu Chromecast / Google TV.",
    castGotIt: "Entendido",
  },
  fr: {
    greeting: "Bonjour",
    appTitle: "Mes Dépenses",
    budgetLabel: "BUDGET MENSUEL",
    remaining: "Restant",
    recentTitle: "Dépenses Récentes",
    emptyList: "Aucune dépense. Touchez le bouton + pour ajouter la première.",
    settingsTitle: "Paramètres",
    monthlyBudget: "BUDGET MENSUEL",
    budgetHelper:
      "Définissez combien vous pouvez dépenser par mois. La barre changera de couleur près de la limite.",
    save: "Enregistrer",
    saveChanges: "Enregistrer",
    cancel: "Annuler",
    delete: "Supprimer",
    invalidValue: "Valeur invalide",
    enterPositive: "Entrez un nombre positif.",
    errorTitle: "Erreur",
    saveError: "Impossible d'enregistrer.",
    deleteError: "Impossible de supprimer. Réessayez.",
    deleteGasto: "Supprimer la dépense",
    confirmDelete: (m, n, _lang) =>
      `Voulez-vous vraiment supprimer la dépense de ${m} (${n.toFixed(2)} ${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}) ?`,
    permRequired: "Autorisation requise",
    permGalleryMsg:
      "Nous avons besoin d'accéder à votre galerie pour lire la capture.",
    permCameraMsg: "L'autorisation de la caméra est requise.",
    addReceipt: "Ajouter un reçu",
    chooseSource: "Comment voulez-vous l'ajouter ?",
    takePhoto: "Prendre une photo",
    fromGallery: "Depuis la galerie",
    retry: "Réessayer",
    couldNotReadImage: "Impossible de lire l'image.",
    loadingTitle: "L'IA lit votre capture...",
    loadingSub: "Extraction du montant, commerçant et catégorie",
    receiptSaved: "Dépense enregistrée !",
    merchant: "Commerçant",
    category: "Catégorie",
    date: "Date",
    amount: "Montant",
    oopsError: "Oups, une erreur est survenue",
    backToDashboard: "Retour au tableau de bord",
    noImage: "Aucune image reçue.",
    aiError: "Erreur lors du traitement de l'image.",
    editGasto: "Modifier la dépense",
    merchantLabel: "COMMERÇANT",
    amountLabel: "MONTANT",
    categoryLabel: "CATÉGORIE",
    dateLabel: "DATE (AAAA-MM-JJ)",
    invalidMerchant: "Commerçant invalide",
    merchantEmpty: "Le commerçant ne peut pas être vide.",
    invalidDate: "Date invalide",
    dateFormat: "Utilisez le format AAAA-MM-JJ.",
    invalidAmount: "Montant invalide",
    selectLanguage: "Choisir la langue",
    byCategory: "Par catégorie",
    allMonths: "Toute la période",
    exportCsv: "Exporter en CSV",
    exportError: "Impossible d'exporter le fichier.",
    exportShareTitle: "Export Mes Dépenses",
    noDataToExport: "Aucune dépense à exporter.",
    exportTitle: "CSV Universel Finance",
    exportSubtitle: "Compatible avec Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint et toute plateforme comptable.",
    exportHint: "Colonnes : Date, Commerce, Catégorie, Montant, Devise.",
    castTitle: "Diffuser sur TV",
    castSubtitle: "Diffusez le tableau de bord et les graphiques vers votre Smart TV via la diffusion native du téléphone.",
    castStep1: "Le téléviseur et le téléphone doivent être sur le même Wi-Fi.",
    castStep2iOS: "iOS · Centre de contrôle → \"Recopie de l'écran\" → Apple TV / AirPlay.",
    castStep2Android: "Android · Réglages rapides → \"Cast\" → Chromecast / Google TV.",
    castGotIt: "Compris",
  },
  de: {
    greeting: "Hallo",
    appTitle: "Meine Ausgaben",
    budgetLabel: "MONATSBUDGET",
    remaining: "Verbleibend",
    recentTitle: "Letzte Ausgaben",
    emptyList:
      "Noch keine Ausgaben. Tippe auf + um die erste hinzuzufügen.",
    settingsTitle: "Einstellungen",
    monthlyBudget: "MONATSBUDGET",
    budgetHelper:
      "Lege fest, wie viel du pro Monat ausgeben kannst. Der Fortschrittsbalken ändert die Farbe nahe der Grenze.",
    save: "Speichern",
    saveChanges: "Speichern",
    cancel: "Abbrechen",
    delete: "Löschen",
    invalidValue: "Ungültiger Wert",
    enterPositive: "Bitte eine positive Zahl eingeben.",
    errorTitle: "Fehler",
    saveError: "Speichern fehlgeschlagen.",
    deleteError: "Konnte nicht gelöscht werden. Bitte erneut versuchen.",
    deleteGasto: "Ausgabe löschen",
    confirmDelete: (m, n, _lang) =>
      `Möchtest du die Ausgabe von ${m} (${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}${n.toFixed(2)}) wirklich löschen?`,
    permRequired: "Berechtigung erforderlich",
    permGalleryMsg:
      "Wir benötigen Zugriff auf deine Galerie, um den Screenshot zu lesen.",
    permCameraMsg: "Kameraberechtigung erforderlich.",
    addReceipt: "Beleg hinzufügen",
    chooseSource: "Wie möchtest du ihn hinzufügen?",
    takePhoto: "Foto aufnehmen",
    fromGallery: "Aus der Galerie",
    retry: "Erneut versuchen",
    couldNotReadImage: "Bild konnte nicht gelesen werden.",
    loadingTitle: "KI liest deinen Screenshot...",
    loadingSub: "Extrahiere Betrag, Händler und Kategorie",
    receiptSaved: "Ausgabe gespeichert!",
    merchant: "Händler",
    category: "Kategorie",
    date: "Datum",
    amount: "Betrag",
    oopsError: "Ups, etwas ist schiefgelaufen",
    backToDashboard: "Zurück zum Dashboard",
    noImage: "Kein Bild erhalten.",
    aiError: "Fehler bei der Bildverarbeitung.",
    editGasto: "Ausgabe bearbeiten",
    merchantLabel: "HÄNDLER",
    amountLabel: "BETRAG",
    categoryLabel: "KATEGORIE",
    dateLabel: "DATUM (JJJJ-MM-TT)",
    invalidMerchant: "Ungültiger Händler",
    merchantEmpty: "Händler darf nicht leer sein.",
    invalidDate: "Ungültiges Datum",
    dateFormat: "Format JJJJ-MM-TT verwenden.",
    invalidAmount: "Ungültiger Betrag",
    selectLanguage: "Sprache wählen",
    byCategory: "Nach Kategorie",
    allMonths: "Gesamter Zeitraum",
    exportCsv: "Als CSV exportieren",
    exportError: "Datei konnte nicht exportiert werden.",
    exportShareTitle: "Export Meine Ausgaben",
    noDataToExport: "Noch keine Ausgaben zum Exportieren.",
    exportTitle: "Universelle Finanz-CSV",
    exportSubtitle: "Kompatibel mit Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint und jeder Buchhaltungsplattform.",
    exportHint: "Spalten: Datum, Händler, Kategorie, Betrag, Währung.",
    castTitle: "An TV übertragen",
    castSubtitle: "Spiegle das Dashboard und die Diagramme über die native Bildschirmübertragung auf deinen Smart TV.",
    castStep1: "TV und Telefon müssen im selben WLAN sein.",
    castStep2iOS: "iOS · Kontrollzentrum → \"Bildschirmsynchronisierung\" → Apple TV / AirPlay.",
    castStep2Android: "Android · Schnelleinstellungen → \"Cast\" → Chromecast / Google TV.",
    castGotIt: "Verstanden",
  },
  pt: {
    greeting: "Olá",
    appTitle: "Minhas Despesas",
    budgetLabel: "ORÇAMENTO MENSAL",
    remaining: "Restante",
    recentTitle: "Despesas Recentes",
    emptyList:
      "Ainda sem despesas. Toque no botão + para adicionar a primeira.",
    settingsTitle: "Ajustes",
    monthlyBudget: "ORÇAMENTO MENSAL",
    budgetHelper:
      "Defina quanto pode gastar por mês. A barra muda de cor ao se aproximar do limite.",
    save: "Guardar",
    saveChanges: "Guardar",
    cancel: "Cancelar",
    delete: "Eliminar",
    invalidValue: "Valor inválido",
    enterPositive: "Introduza um número positivo.",
    errorTitle: "Erro",
    saveError: "Não foi possível guardar.",
    deleteError: "Não foi possível eliminar. Tente novamente.",
    deleteGasto: "Eliminar despesa",
    confirmDelete: (m, n, _lang) =>
      `Tem certeza que deseja eliminar a despesa de ${m} (${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}${n.toFixed(2)})?`,
    permRequired: "Permissão necessária",
    permGalleryMsg:
      "Precisamos de acesso à sua galeria para ler a captura.",
    permCameraMsg: "Permissão de câmara necessária.",
    addReceipt: "Adicionar recibo",
    chooseSource: "Como queres adicionar?",
    takePhoto: "Tirar foto",
    fromGallery: "Da galeria",
    retry: "Tentar novamente",
    couldNotReadImage: "Não foi possível ler a imagem.",
    loadingTitle: "A IA está a ler a sua captura...",
    loadingSub: "A extrair valor, comerciante e categoria",
    receiptSaved: "Despesa registada!",
    merchant: "Comerciante",
    category: "Categoria",
    date: "Data",
    amount: "Valor",
    oopsError: "Ups, algo correu mal",
    backToDashboard: "Voltar ao Painel",
    noImage: "Nenhuma imagem recebida.",
    aiError: "Erro ao processar a imagem.",
    editGasto: "Editar Despesa",
    merchantLabel: "COMERCIANTE",
    amountLabel: "VALOR",
    categoryLabel: "CATEGORIA",
    dateLabel: "DATA (AAAA-MM-DD)",
    invalidMerchant: "Comerciante inválido",
    merchantEmpty: "O comerciante não pode estar vazio.",
    invalidDate: "Data inválida",
    dateFormat: "Use o formato AAAA-MM-DD.",
    invalidAmount: "Valor inválido",
    selectLanguage: "Selecionar idioma",
    byCategory: "Por categoria",
    allMonths: "Todo o período",
    exportCsv: "Exportar para CSV",
    exportError: "Não foi possível exportar o ficheiro.",
    exportShareTitle: "Exportação das Minhas Despesas",
    noDataToExport: "Ainda não há despesas para exportar.",
    exportTitle: "CSV Universal de Finanças",
    exportSubtitle: "Compatível com Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint e qualquer plataforma de contabilidade.",
    exportHint: "Colunas: Data, Comércio, Categoria, Valor, Moeda.",
    castTitle: "Transmitir para TV",
    castSubtitle: "Projete o painel e os gráficos na sua Smart TV usando o espelhamento nativo do telefone.",
    castStep1: "TV e telemóvel devem estar na mesma Wi-Fi.",
    castStep2iOS: "iOS · Centro de Controlo → \"Espelhamento de Ecrã\" → Apple TV / AirPlay.",
    castStep2Android: "Android · Definições rápidas → \"Transmitir\" → Chromecast / Google TV.",
    castGotIt: "Entendido",
  },
  it: {
    greeting: "Ciao",
    appTitle: "Le Mie Spese",
    budgetLabel: "BUDGET MENSILE",
    remaining: "Rimanente",
    recentTitle: "Spese Recenti",
    emptyList: "Nessuna spesa. Tocca + per aggiungere la prima.",
    settingsTitle: "Impostazioni",
    monthlyBudget: "BUDGET MENSILE",
    budgetHelper:
      "Imposta quanto puoi spendere al mese. La barra cambierà colore vicino al limite.",
    save: "Salva",
    saveChanges: "Salva",
    cancel: "Annulla",
    delete: "Elimina",
    invalidValue: "Valore non valido",
    enterPositive: "Inserisci un numero positivo.",
    errorTitle: "Errore",
    saveError: "Impossibile salvare.",
    deleteError: "Impossibile eliminare. Riprova.",
    deleteGasto: "Elimina spesa",
    confirmDelete: (m, n, _lang) =>
      `Sei sicuro di voler eliminare la spesa di ${m} (${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}${n.toFixed(2)})?`,
    permRequired: "Permesso necessario",
    permGalleryMsg:
      "Ci serve l'accesso alla tua galleria per leggere lo screenshot.",
    permCameraMsg: "Permesso fotocamera richiesto.",
    addReceipt: "Aggiungi ricevuta",
    chooseSource: "Come vuoi aggiungerla?",
    takePhoto: "Scatta foto",
    fromGallery: "Dalla galleria",
    retry: "Riprova",
    couldNotReadImage: "Impossibile leggere l'immagine.",
    loadingTitle: "L'IA sta leggendo il tuo screenshot...",
    loadingSub: "Estrazione di importo, commerciante e categoria",
    receiptSaved: "Spesa salvata!",
    merchant: "Commerciante",
    category: "Categoria",
    date: "Data",
    amount: "Importo",
    oopsError: "Ops, qualcosa è andato storto",
    backToDashboard: "Torna al Dashboard",
    noImage: "Nessuna immagine ricevuta.",
    aiError: "Errore nell'elaborazione dell'immagine.",
    editGasto: "Modifica Spesa",
    merchantLabel: "COMMERCIANTE",
    amountLabel: "IMPORTO",
    categoryLabel: "CATEGORIA",
    dateLabel: "DATA (AAAA-MM-GG)",
    invalidMerchant: "Commerciante non valido",
    merchantEmpty: "Il commerciante non può essere vuoto.",
    invalidDate: "Data non valida",
    dateFormat: "Usa il formato AAAA-MM-GG.",
    invalidAmount: "Importo non valido",
    selectLanguage: "Seleziona lingua",
    byCategory: "Per categoria",
    allMonths: "Tutto il periodo",
    exportCsv: "Esporta in CSV",
    exportError: "Impossibile esportare il file.",
    exportShareTitle: "Esportazione Le Mie Spese",
    noDataToExport: "Nessuna spesa da esportare.",
    exportTitle: "CSV Universale di Finanza",
    exportSubtitle: "Compatibile con Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint e qualsiasi piattaforma di contabilità.",
    exportHint: "Colonne: Data, Esercente, Categoria, Importo, Valuta.",
    castTitle: "Trasmetti alla TV",
    castSubtitle: "Proietta dashboard e grafici sulla tua Smart TV usando il mirroring nativo del telefono.",
    castStep1: "TV e telefono devono essere sulla stessa Wi-Fi.",
    castStep2iOS: "iOS · Centro di Controllo → \"Duplica Schermo\" → Apple TV / AirPlay.",
    castStep2Android: "Android · Impostazioni rapide → \"Trasmetti\" → Chromecast / Google TV.",
    castGotIt: "Capito",
  },
  ja: {
    greeting: "こんにちは",
    appTitle: "支出",
    budgetLabel: "月予算",
    remaining: "残り",
    recentTitle: "最近の支出",
    emptyList: "支出はまだありません。+ボタンで追加してください。",
    settingsTitle: "設定",
    monthlyBudget: "月予算",
    budgetHelper:
      "月の支出上限を設定します。上限に近づくとバーの色が変わります。",
    save: "保存",
    saveChanges: "保存",
    cancel: "キャンセル",
    delete: "削除",
    invalidValue: "無効な値",
    enterPositive: "正の数を入力してください。",
    errorTitle: "エラー",
    saveError: "保存できませんでした。",
    deleteError: "削除できませんでした。もう一度お試しください。",
    deleteGasto: "支出を削除",
    confirmDelete: (m, n, _lang) =>
      `${m}（${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}${n.toFixed(2)}）の支出を削除してもよろしいですか？`,
    permRequired: "権限が必要です",
    permGalleryMsg: "スクリーンショットを読み取るためギャラリーへのアクセスが必要です。",
    permCameraMsg: "カメラの権限が必要です。",
    addReceipt: "領収書を追加",
    chooseSource: "どのように追加しますか?",
    takePhoto: "写真を撮る",
    fromGallery: "ギャラリーから",
    retry: "再試行",
    couldNotReadImage: "画像を読み込めませんでした。",
    loadingTitle: "AIがスクリーンショットを読み取っています...",
    loadingSub: "金額、店舗、カテゴリを抽出中",
    receiptSaved: "支出を保存しました！",
    merchant: "店舗",
    category: "カテゴリ",
    date: "日付",
    amount: "金額",
    oopsError: "問題が発生しました",
    backToDashboard: "ダッシュボードへ戻る",
    noImage: "画像が受信されませんでした。",
    aiError: "画像の処理中にエラーが発生しました。",
    editGasto: "支出を編集",
    merchantLabel: "店舗",
    amountLabel: "金額",
    categoryLabel: "カテゴリ",
    dateLabel: "日付 (YYYY-MM-DD)",
    invalidMerchant: "無効な店舗",
    merchantEmpty: "店舗名は空にできません。",
    invalidDate: "無効な日付",
    dateFormat: "YYYY-MM-DD形式を使用してください。",
    invalidAmount: "無効な金額",
    selectLanguage: "言語を選択",
    byCategory: "カテゴリ別",
    allMonths: "全期間",
    exportCsv: "CSVにエクスポート",
    exportError: "ファイルをエクスポートできませんでした。",
    exportShareTitle: "支出のエクスポート",
    noDataToExport: "エクスポートする支出がありません。",
    exportTitle: "ユニバーサル財務CSV",
    exportSubtitle: "Excel、Google Sheets、QuickBooks、Spendee、Wallet、Mint など、あらゆる会計プラットフォームと互換性があります。",
    exportHint: "列: 日付、店舗、カテゴリ、金額、通貨。",
    castTitle: "TVにキャスト",
    castSubtitle: "電話のネイティブ画面ミラーリングを使用して、ダッシュボードをスマートTVに投影します。",
    castStep1: "テレビと電話は同じWi-Fi上にある必要があります。",
    castStep2iOS: "iOS · コントロールセンター → 「画面ミラーリング」→ Apple TV / AirPlay。",
    castStep2Android: "Android · クイック設定 → 「キャスト」→ Chromecast / Google TV。",
    castGotIt: "了解",
  },
  zh: {
    greeting: "你好",
    appTitle: "我的支出",
    budgetLabel: "每月预算",
    remaining: "剩余",
    recentTitle: "最近支出",
    emptyList: "暂无支出。点击 + 添加第一笔。",
    settingsTitle: "设置",
    monthlyBudget: "每月预算",
    budgetHelper: "设置每月支出上限。接近上限时进度条会变色。",
    save: "保存",
    saveChanges: "保存",
    cancel: "取消",
    delete: "删除",
    invalidValue: "无效值",
    enterPositive: "请输入正数。",
    errorTitle: "错误",
    saveError: "无法保存。",
    deleteError: "无法删除,请重试。",
    deleteGasto: "删除支出",
    confirmDelete: (m, n, _lang) =>
      `确定要删除来自 ${m} 的支出（${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}${n.toFixed(2)}）吗？`,
    permRequired: "需要权限",
    permGalleryMsg: "我们需要访问您的相册以读取截图。",
    permCameraMsg: "需要相机权限。",
    addReceipt: "添加收据",
    chooseSource: "想如何添加?",
    takePhoto: "拍照",
    fromGallery: "从相册选择",
    retry: "重试",
    couldNotReadImage: "无法读取图片。",
    loadingTitle: "AI 正在读取您的截图...",
    loadingSub: "正在提取金额、商家和类别",
    receiptSaved: "支出已保存！",
    merchant: "商家",
    category: "类别",
    date: "日期",
    amount: "金额",
    oopsError: "哎呀,出错了",
    backToDashboard: "返回仪表板",
    noImage: "未收到图片。",
    aiError: "处理图片时出错。",
    editGasto: "编辑支出",
    merchantLabel: "商家",
    amountLabel: "金额",
    categoryLabel: "类别",
    dateLabel: "日期 (YYYY-MM-DD)",
    invalidMerchant: "无效商家",
    merchantEmpty: "商家不能为空。",
    invalidDate: "无效日期",
    dateFormat: "请使用 YYYY-MM-DD 格式。",
    invalidAmount: "无效金额",
    selectLanguage: "选择语言",
    byCategory: "按类别",
    allMonths: "全部时间",
    exportCsv: "导出为 CSV",
    exportError: "无法导出文件。",
    exportShareTitle: "我的支出导出",
    noDataToExport: "暂无支出可导出。",
    exportTitle: "通用财务 CSV",
    exportSubtitle: "兼容 Excel、Google Sheets、QuickBooks、Spendee、Wallet、Mint 等任何会计平台。",
    exportHint: "列：日期、商家、类别、金额、货币。",
    castTitle: "投屏到电视",
    castSubtitle: "使用手机原生屏幕镜像将仪表板和图表投射到智能电视。",
    castStep1: "电视和手机必须在同一 Wi-Fi 网络中。",
    castStep2iOS: "iOS · 控制中心 → \"屏幕镜像\" → Apple TV / AirPlay。",
    castStep2Android: "Android · 快速设置 → \"投屏\" → Chromecast / Google TV。",
    castGotIt: "知道了",
  },
  ko: {
    greeting: "안녕하세요",
    appTitle: "내 지출",
    budgetLabel: "월 예산",
    remaining: "남은 금액",
    recentTitle: "최근 지출",
    emptyList: "지출이 없습니다. + 버튼을 눌러 추가하세요.",
    settingsTitle: "설정",
    monthlyBudget: "월 예산",
    budgetHelper:
      "월별 지출 한도를 설정하세요. 한도에 가까워지면 진행 막대 색이 바뀝니다.",
    save: "저장",
    saveChanges: "저장",
    cancel: "취소",
    delete: "삭제",
    invalidValue: "잘못된 값",
    enterPositive: "양수를 입력하세요.",
    errorTitle: "오류",
    saveError: "저장할 수 없습니다.",
    deleteError: "삭제할 수 없습니다. 다시 시도하세요.",
    deleteGasto: "지출 삭제",
    confirmDelete: (m, n, _lang) =>
      `${m} 의 지출 (${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')}${n.toFixed(2)}) 을 삭제하시겠습니까?`,
    permRequired: "권한 필요",
    permGalleryMsg: "스크린샷을 읽으려면 갤러리 접근이 필요합니다.",
    permCameraMsg: "카메라 권한이 필요합니다.",
    addReceipt: "영수증 추가",
    chooseSource: "어떻게 추가하시겠습니까?",
    takePhoto: "사진 찍기",
    fromGallery: "갤러리에서",
    retry: "다시 시도",
    couldNotReadImage: "이미지를 읽을 수 없습니다.",
    loadingTitle: "AI가 스크린샷을 읽고 있습니다...",
    loadingSub: "금액, 가맹점, 카테고리 추출 중",
    receiptSaved: "지출이 저장되었습니다!",
    merchant: "가맹점",
    category: "카테고리",
    date: "날짜",
    amount: "금액",
    oopsError: "문제가 발생했습니다",
    backToDashboard: "대시보드로 돌아가기",
    noImage: "이미지를 받지 못했습니다.",
    aiError: "이미지 처리 오류.",
    editGasto: "지출 편집",
    merchantLabel: "가맹점",
    amountLabel: "금액",
    categoryLabel: "카테고리",
    dateLabel: "날짜 (YYYY-MM-DD)",
    invalidMerchant: "잘못된 가맹점",
    merchantEmpty: "가맹점은 비울 수 없습니다.",
    invalidDate: "잘못된 날짜",
    dateFormat: "YYYY-MM-DD 형식을 사용하세요.",
    invalidAmount: "잘못된 금액",
    selectLanguage: "언어 선택",
    byCategory: "카테고리별",
    allMonths: "전체 기간",
    exportCsv: "CSV로 내보내기",
    exportError: "파일을 내보낼 수 없습니다.",
    exportShareTitle: "내 지출 내보내기",
    noDataToExport: "내보낼 지출이 없습니다.",
    exportTitle: "유니버설 금융 CSV",
    exportSubtitle: "Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint 등 모든 회계 플랫폼과 호환됩니다.",
    exportHint: "열: 날짜, 가맹점, 카테고리, 금액, 통화.",
    castTitle: "TV로 캐스트",
    castSubtitle: "휴대폰의 기본 화면 미러링을 사용하여 대시보드를 스마트 TV로 투사합니다.",
    castStep1: "TV와 휴대폰이 같은 Wi-Fi에 있어야 합니다.",
    castStep2iOS: "iOS · 제어 센터 → \"화면 미러링\" → Apple TV / AirPlay.",
    castStep2Android: "Android · 빠른 설정 → \"캐스트\" → Chromecast / Google TV.",
    castGotIt: "확인",
  },
  ru: {
    greeting: "Привет",
    appTitle: "Мои Расходы",
    budgetLabel: "МЕСЯЧНЫЙ БЮДЖЕТ",
    remaining: "Осталось",
    recentTitle: "Последние Расходы",
    emptyList: "Пока нет расходов. Нажмите + чтобы добавить первый.",
    settingsTitle: "Настройки",
    monthlyBudget: "МЕСЯЧНЫЙ БЮДЖЕТ",
    budgetHelper:
      "Установите, сколько вы можете тратить в месяц. Полоса изменит цвет при приближении к лимиту.",
    save: "Сохранить",
    saveChanges: "Сохранить",
    cancel: "Отмена",
    delete: "Удалить",
    invalidValue: "Неверное значение",
    enterPositive: "Введите положительное число.",
    errorTitle: "Ошибка",
    saveError: "Не удалось сохранить.",
    deleteError: "Не удалось удалить. Попробуйте снова.",
    deleteGasto: "Удалить расход",
    confirmDelete: (m, n, _lang) =>
      `Удалить расход из ${m} (${n.toFixed(2)} ${(_lang==='fr'||_lang==='de'||_lang==='pt'||_lang==='it'?'€':_lang==='ja'||_lang==='zh'?'¥':_lang==='ko'?'₩':_lang==='ru'?'₽':'$')})?`,
    permRequired: "Требуется разрешение",
    permGalleryMsg:
      "Нам нужен доступ к галерее, чтобы прочитать скриншот.",
    permCameraMsg: "Требуется разрешение камеры.",
    addReceipt: "Добавить чек",
    chooseSource: "Как вы хотите добавить?",
    takePhoto: "Сделать фото",
    fromGallery: "Из галереи",
    retry: "Повторить",
    couldNotReadImage: "Не удалось прочитать изображение.",
    loadingTitle: "ИИ читает ваш скриншот...",
    loadingSub: "Извлечение суммы, продавца и категории",
    receiptSaved: "Расход сохранён!",
    merchant: "Продавец",
    category: "Категория",
    date: "Дата",
    amount: "Сумма",
    oopsError: "Что-то пошло не так",
    backToDashboard: "Вернуться к панели",
    noImage: "Изображение не получено.",
    aiError: "Ошибка обработки изображения.",
    editGasto: "Редактировать расход",
    merchantLabel: "ПРОДАВЕЦ",
    amountLabel: "СУММА",
    categoryLabel: "КАТЕГОРИЯ",
    dateLabel: "ДАТА (ГГГГ-ММ-ДД)",
    invalidMerchant: "Неверный продавец",
    merchantEmpty: "Продавец не может быть пустым.",
    invalidDate: "Неверная дата",
    dateFormat: "Используйте формат ГГГГ-ММ-ДД.",
    invalidAmount: "Неверная сумма",
    selectLanguage: "Выберите язык",
    byCategory: "По категориям",
    allMonths: "За всё время",
    exportCsv: "Экспорт в CSV",
    exportError: "Не удалось экспортировать файл.",
    exportShareTitle: "Экспорт моих расходов",
    noDataToExport: "Нет расходов для экспорта.",
    exportTitle: "Универсальный финансовый CSV",
    exportSubtitle: "Совместим с Excel, Google Sheets, QuickBooks, Spendee, Wallet, Mint и любой бухгалтерской платформой.",
    exportHint: "Столбцы: Дата, Продавец, Категория, Сумма, Валюта.",
    castTitle: "Транслировать на ТВ",
    castSubtitle: "Отображайте панель и графики на Smart TV через нативное зеркалирование экрана.",
    castStep1: "ТВ и телефон должны быть в одной сети Wi-Fi.",
    castStep2iOS: "iOS · Пункт управления → \"Повтор экрана\" → Apple TV / AirPlay.",
    castStep2Android: "Android · Быстрые настройки → \"Cast\" → Chromecast / Google TV.",
    castGotIt: "Понятно",
  },
  // Arabic — full pack assembled below via spread of `en` to keep TS happy
  // without forcing translation of every string up-front.
  ar: {} as Pack,
};

// --- Arabic translation overrides ---------------------------------------
// We start from `en` so every Pack key is present (TS-safe) and then
// override the most visible labels in Arabic. Untranslated strings will
// render in English on screen until they are filled in, which is a sane
// fallback for a brand-new locale.
const AR_OVERRIDES: Partial<Pack> = {
  greeting: "مرحبا",
  appTitle: "مصاريفي",
  budgetLabel: "الميزانية الشهرية",
  remaining: "المتبقي",
  recentTitle: "المصاريف الأخيرة",
  emptyList: "لا توجد مصاريف بعد. اضغط + لإضافة أول واحد.",
  settingsTitle: "الإعدادات",
  monthlyBudget: "الميزانية الشهرية",
  budgetHelper: "حدد ميزانيتك الشهرية لتتبع نفقاتك.",
  save: "حفظ",
  saveChanges: "حفظ التغييرات",
  cancel: "إلغاء",
  delete: "حذف",
  invalidValue: "قيمة غير صالحة",
  enterPositive: "أدخل رقمًا موجبًا.",
  errorTitle: "خطأ",
  saveError: "تعذر الحفظ. حاول مرة أخرى.",
  deleteError: "تعذر الحذف. حاول مرة أخرى.",
  deleteGasto: "حذف المصروف",
  confirmDelete: (m: string, n: number, lang?: string) => {
    // Format the amount using Arabic-Indic digits when the user is in ar-AE
    const formatted = (() => {
      try {
        return new Intl.NumberFormat(lang === "ar" ? "ar-AE" : "en-US", {
          maximumFractionDigits: 2,
        }).format(n);
      } catch {
        return String(n);
      }
    })();
    return `هل تريد بالتأكيد حذف "${m}" بقيمة ${formatted}؟`;
  },
  permRequired: "الإذن مطلوب",
  permGalleryMsg: "نحتاج للوصول إلى معرضك لقراءة لقطة الشاشة.",
  permCameraMsg: "إذن الكاميرا مطلوب.",
  retry: "إعادة المحاولة",
  couldNotReadImage: "تعذر قراءة الصورة. حاول مرة أخرى.",
  addReceipt: "إضافة إيصال",
  chooseSource: "كيف تريد إضافته؟",
  takePhoto: "التقاط صورة",
  fromGallery: "من المعرض",
  loadingTitle: "الذكاء الاصطناعي يقرأ الإيصال...",
  loadingSub: "استخراج المبلغ والمتجر والفئة والتاريخ.",
  receiptSaved: "تم حفظ الإيصال بنجاح",
  merchant: "المتجر",
  category: "الفئة",
  date: "التاريخ",
  amount: "المبلغ",
  oopsError: "حدث خطأ ما",
  backToDashboard: "العودة إلى الرئيسية",
  noImage: "لم يتم استلام أي صورة.",
  aiError: "تعذر على الذكاء الاصطناعي قراءة الإيصال.",
  editGasto: "تعديل المصروف",
  merchantLabel: "اسم المتجر",
  amountLabel: "المبلغ",
  categoryLabel: "الفئة",
  dateLabel: "التاريخ",
  invalidMerchant: "اسم متجر غير صالح",
  merchantEmpty: "اسم المتجر مطلوب.",
  invalidDate: "تاريخ غير صالح",
  dateFormat: "استخدم الصيغة YYYY-MM-DD.",
  invalidAmount: "مبلغ غير صالح",
  selectLanguage: "اختر البلد والعملة",
  byCategory: "حسب الفئة",
  allMonths: "كل الأشهر",
  exportCsv: "تصدير CSV",
  exportError: "تعذر تصدير الملف.",
  exportShareTitle: "مصاريفي",
  noDataToExport: "لا توجد بيانات للتصدير.",
  exportTitle: "تصدير البيانات",
  exportSubtitle: "احفظ مصاريفك كملف CSV.",
  exportHint: "متوافق مع Excel و Google Sheets و QuickBooks.",
  castTitle: "البث إلى التلفاز",
  castSubtitle: "اعرض مصاريفك على شاشة كبيرة.",
  castStep1: "تأكد من أن هاتفك والتلفاز على نفس شبكة الواي فاي.",
  castStep2iOS: "افتح مركز التحكم وانقر على «نسخ الشاشة».",
  castStep2Android: "اسحب لأسفل وانقر على «بث الشاشة».",
  castGotIt: "حسنًا",
};
PACKS.ar = { ...PACKS.en, ...AR_OVERRIDES };

type Ctx = {
  lang: Lang;
  t: Pack;
  setLang: (l: Lang) => void;
  catLabel: (c: string) => string;
  /** Active region (country + currency + UI language). */
  region: Region;
  /** ISO-4217 code derived from the active region. */
  currency: string;
  setRegion: (id: string) => void;
  /** True when the active language is right-to-left (Arabic, Hebrew, …). */
  isRTL: boolean;
  /** BCP-47 locale string used by Intl APIs (e.g. "es-CO", "ar-AE"). */
  locale: string;
};

const I18nContext = createContext<Ctx | null>(null);
const STORAGE_KEY = "app_lang_v2";
const REGION_STORAGE_KEY = "app_region_v1";

function detectDeviceLang(): Lang {
  // App default is English. The user can still change it manually from the
  // language picker; that preference is persisted to storage and re-applied
  // on next launch.
  return "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [regionId, setRegionIdState] = useState<string>(DEFAULT_REGION_ID);

  useEffect(() => {
    (async () => {
      // Migration: try the new region key first, fall back to old lang key.
      const savedRegion = await storage.getItem<string>(REGION_STORAGE_KEY, "");
      if (savedRegion && REGIONS.some((r) => r.id === savedRegion)) {
        setRegionIdState(savedRegion as string);
        return;
      }
      const savedLang = await storage.getItem<string>(STORAGE_KEY, "");
      if (savedLang) {
        // Try to map old "en"/"es"/… single-lang preference to the FIRST
        // region that uses that language. The user can fine-tune later via
        // the new country picker.
        const r = REGIONS.find((x) => x.langCode === savedLang);
        if (r) {
          setRegionIdState(r.id);
          storage.setItem(REGION_STORAGE_KEY, r.id);
          return;
        }
      }
      // No saved preference → default region. Persist so the same is
      // restored next launch (until the user changes it).
      setRegionIdState(DEFAULT_REGION_ID);
      storage.setItem(REGION_STORAGE_KEY, DEFAULT_REGION_ID);
    })();
  }, []);

  const setRegion = useCallback((id: string) => {
    setRegionIdState(id);
    storage.setItem(REGION_STORAGE_KEY, id);
  }, []);

  // Apply RTL layout when the active language is Arabic (or any other RTL
  // language we add later). On native React Native this only fully takes
  // effect after a reload — we call forceRTL on every change so the next
  // launch already mirrors the layout, and we expose `isRTL` so individual
  // components can flip `flexDirection: row-reverse` immediately for the
  // current session without waiting for the reload.
  useEffect(() => {
    const region = regionById(regionId);
    const rtl = region.langCode === "ar";
    try {
      if (I18nManager.isRTL !== rtl) {
        I18nManager.allowRTL(rtl);
        I18nManager.forceRTL(rtl);
      }
    } catch {
      // I18nManager is a no-op on web — safe to ignore.
    }
  }, [regionId]);

  // Back-compat shim: setLang(lang) picks the first region matching that
  // language so older call sites keep working.
  const setLang = useCallback(
    (l: Lang) => {
      const r = REGIONS.find((x) => x.langCode === l);
      if (r) setRegion(r.id);
    },
    [setRegion]
  );

  const value = useMemo<Ctx>(() => {
    const region = regionById(regionId);
    const lang = region.langCode as Lang;
    const t = PACKS[lang];
    const catMap = CAT[lang] || CAT.en;
    return {
      lang,
      t,
      setLang,
      catLabel: (c: string) => catMap[c] ?? c,
      region,
      currency: region.currency,
      setRegion,
      isRTL: lang === "ar",
      // BCP-47 locale string — region.id already follows this format
      // (e.g. "es-CO", "ar-AE") which Intl APIs consume directly.
      locale: region.id,
    };
  }, [regionId, setLang, setRegion]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): Ctx {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    const region = regionById(DEFAULT_REGION_ID);
    const t = PACKS[region.langCode as Lang];
    return {
      lang: region.langCode as Lang,
      t,
      setLang: () => {},
      catLabel: (c: string) => CAT.en[c] ?? c,
      region,
      currency: region.currency,
      setRegion: () => {},
      isRTL: region.langCode === "ar",
      locale: region.id,
    };
  }
  return ctx;
}
