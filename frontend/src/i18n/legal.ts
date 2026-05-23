/**
 * Legal & danger-zone copy, kept out of the giant i18n/index.tsx so the
 * dashboard pack stays focused. Spanish + English are fully written;
 * every other language falls back to English so the gate never paints
 * empty boxes during App Review.
 */

export type LegalPack = {
  legalTitle: string;
  legalSubtitle: string;
  legalSection1Title: string;
  legalSection1Body: string;
  legalSection2Title: string;
  legalSection2Body: string;
  legalSection3Title: string;
  legalSection3Body: string;
  legalSection4Title: string;
  legalSection4Body: string;
  legalAccept: string;
  legalFootnote: string;
  // Danger zone (Settings -> Delete account & data)
  dangerZoneLabel: string;
  deleteAccountHelper: string;
  deleteAccountCta: string;
  deleteAccountConfirmTitle: string;
  deleteAccountConfirmBody: string;
  deleteAccountConfirmCta: string;
  deleteAccountDoneTitle: string;
  deleteAccountDone: string;
  deleteAccountErrorTitle: string;
  deleteAccountError: string;
};

const EN: LegalPack = {
  legalTitle: "Welcome to My Expenses",
  legalSubtitle:
    "Before you start, please review and accept our Terms of Service and Privacy Policy.",
  legalSection1Title: "WHAT WE STORE",
  legalSection1Body:
    "This app stores your expense entries, monthly budget, currency wallets and AI-extracted receipt fields on our secure backend. We do NOT store the original receipt photos after the AI has finished reading them.",
  legalSection2Title: "AI PROCESSING",
  legalSection2Body:
    "Receipt photos and voice / text notes are sent to OpenAI for OCR and parsing. OpenAI processes them only to extract amount, merchant, category, date and currency; no images are retained for model training.",
  legalSection3Title: "YOUR RIGHTS",
  legalSection3Body:
    "You can export all of your data as a CSV at any time, edit or delete individual expenses, and permanently remove every record we hold for you from the Settings → Delete Account & Data button.",
  legalSection4Title: "CONTACT",
  legalSection4Body:
    "Questions about this policy, your data or a deletion request? Reach out via the support email in the App Store listing.",
  legalAccept: "I Accept and Continue",
  legalFootnote: "You must accept to use the app.",
  dangerZoneLabel: "DANGER ZONE",
  deleteAccountHelper:
    "Permanently delete every expense, wallet and setting we hold for you. This action cannot be undone.",
  deleteAccountCta: "Delete Account & Data",
  deleteAccountConfirmTitle: "Delete everything?",
  deleteAccountConfirmBody:
    "This will erase every expense, wallet and preference from our servers and your device. This cannot be undone.",
  deleteAccountConfirmCta: "Delete",
  deleteAccountDoneTitle: "Account deleted",
  deleteAccountDone:
    "All your data has been permanently removed. The app will return to its first-launch state.",
  deleteAccountErrorTitle: "Could not delete",
  deleteAccountError:
    "Something went wrong while deleting your data. Please try again or contact support if the problem persists.",
};

const ES: LegalPack = {
  legalTitle: "Bienvenido a Mis Gastos",
  legalSubtitle:
    "Antes de empezar, revisa y acepta nuestros Términos de Servicio y Política de Privacidad.",
  legalSection1Title: "QUÉ GUARDAMOS",
  legalSection1Body:
    "Esta app guarda tus gastos, presupuesto mensual, billeteras por moneda y los datos que la IA extrae de los recibos en nuestro backend seguro. NO conservamos la foto original del recibo después de que la IA termina de leerla.",
  legalSection2Title: "PROCESAMIENTO CON IA",
  legalSection2Body:
    "Las fotos de los recibos y los dictados de voz / texto se envían a OpenAI para OCR y análisis. OpenAI los procesa solo para extraer monto, comercio, categoría, fecha y moneda; las imágenes no se conservan para entrenar modelos.",
  legalSection3Title: "TUS DERECHOS",
  legalSection3Body:
    "Puedes exportar todos tus datos como CSV en cualquier momento, editar o eliminar gastos individuales, y borrar para siempre toda tu información desde Ajustes → Eliminar cuenta y datos.",
  legalSection4Title: "CONTACTO",
  legalSection4Body:
    "¿Preguntas sobre esta política, tus datos o una solicitud de eliminación? Escríbenos al correo de soporte que aparece en la ficha de App Store.",
  legalAccept: "Acepto y continuar",
  legalFootnote: "Debes aceptar para usar la app.",
  dangerZoneLabel: "ZONA DE PELIGRO",
  deleteAccountHelper:
    "Borrar para siempre todos los gastos, billeteras y configuraciones que tenemos sobre ti. Esta acción no se puede deshacer.",
  deleteAccountCta: "Eliminar cuenta y datos",
  deleteAccountConfirmTitle: "¿Eliminar todo?",
  deleteAccountConfirmBody:
    "Se borrarán todos los gastos, billeteras y preferencias de nuestros servidores y de tu dispositivo. Esto no se puede deshacer.",
  deleteAccountConfirmCta: "Eliminar",
  deleteAccountDoneTitle: "Cuenta eliminada",
  deleteAccountDone:
    "Todos tus datos han sido borrados permanentemente. La app volverá a su estado inicial.",
  deleteAccountErrorTitle: "No se pudo eliminar",
  deleteAccountError:
    "Ocurrió un error al borrar tus datos. Intenta de nuevo o contacta a soporte si el problema persiste.",
};

const PACKS: Record<string, LegalPack> = {
  en: EN,
  es: ES,
  // Romance + Asian + Arabic languages: fall back to English. We'll
  // translate these in a future release once the legal copy stabilises.
  fr: EN,
  de: EN,
  pt: EN,
  it: EN,
  ja: EN,
  zh: EN,
  ko: EN,
  ru: EN,
  ar: EN,
};

export function getLegalPack(lang: string | undefined): LegalPack {
  if (!lang) return EN;
  return PACKS[lang.toLowerCase()] || EN;
}
