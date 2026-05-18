import { getLocaleFor } from "./format";
import type { Lang } from "@/src/i18n";

/**
 * Detect the thousand and decimal separators for a given app language by
 * asking Intl.NumberFormat to format a fixture number. Falls back gracefully
 * on engines without full Intl support.
 */
function detectSeparators(lang: Lang | string): {
  thousand: string;
  decimal: string;
} {
  try {
    const parts = new Intl.NumberFormat(getLocaleFor(lang), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).formatToParts(1234.5);
    const thousand = parts.find((p) => p.type === "group")?.value ?? ",";
    const decimal = parts.find((p) => p.type === "decimal")?.value ?? ".";
    return { thousand, decimal };
  } catch {
    return { thousand: ",", decimal: "." };
  }
}

/**
 * Format a user-typed string into a locale-aware money mask.
 *
 *   typed   "47400"       en →  "47,400.00"   es → "47.400,00"
 *   typed   "47400.5"     en →  "47,400.50"
 *   typed   "47400,5"     es →  "47.400,50"   en → "47,400.50"
 *
 * Rules:
 *  - Only digits and ONE decimal separator are kept (any locale's separator
 *    or "." / "," is accepted).
 *  - Integer part gets locale thousand grouping.
 *  - Decimal part is padded to 2 digits when the user has typed at least one.
 *  - Empty input returns "".
 */
export function maskMoney(raw: string, lang: Lang | string): string {
  if (raw == null) return "";
  const { thousand, decimal } = detectSeparators(lang);

  // STEP 1 — Strip any previously-injected thousand separators from the
  // string. This is critical: when the field already shows "4,740" (English
  // locale) and the user presses another digit, the resulting onChangeText
  // value is "4,7400". Without this step, the mask would interpret the comma
  // as a decimal separator and the value would collapse to "4.74".
  let cleaned = "";
  if (thousand) {
    cleaned = raw.split(thousand).join("");
  } else {
    cleaned = raw;
  }

  // STEP 2 — Keep digits and AT MOST ONE decimal separator. Accept both
  // "." and "," as decimal input (the user keyboard may differ from locale).
  let normalized = "";
  let seenDot = false;
  for (const ch of cleaned) {
    if (ch >= "0" && ch <= "9") {
      normalized += ch;
    } else if (!seenDot && (ch === decimal || ch === "." || ch === ",")) {
      // The locale decimal always wins; "." and "," are accepted as aliases
      // EXCEPT when one of them is the thousand separator (already stripped).
      normalized += ".";
      seenDot = true;
    }
  }
  if (!normalized) return "";

  const dotIdx = normalized.indexOf(".");
  let intPart = dotIdx === -1 ? normalized : normalized.slice(0, dotIdx);
  let decPart = dotIdx === -1 ? "" : normalized.slice(dotIdx + 1).slice(0, 2);

  // Strip leading zeros but keep at least one digit.
  intPart = intPart.replace(/^0+(?=\d)/, "");
  if (intPart === "") intPart = "0";

  // Insert thousand separators every 3 digits from the right.
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, "\u0000");
  const intFormatted = grouped.split("\u0000").join(thousand);

  if (dotIdx === -1) return intFormatted;
  // While the field is "47," we keep "47," (no padding).
  const decShown = decPart.length === 0 ? "" : decPart.padEnd(2, "0");
  return decShown
    ? `${intFormatted}${decimal}${decShown}`
    : `${intFormatted}${decimal}`;
}

/** Inverse: turn a masked display string back into a JS number. */
export function unmaskMoney(masked: string, lang: Lang | string): number {
  if (!masked) return NaN;
  const { thousand, decimal } = detectSeparators(lang);
  // Remove thousand separators, replace locale decimal with ".".
  // Also accept "." or "," as decimal for resilience.
  let s = masked.split(thousand).join("");
  s = s.replace(decimal, ".");
  // If the locale's decimal was "," but the user typed ".", that also works.
  // Strip anything that isn't [0-9.] now.
  s = s.replace(/[^\d.]/g, "");
  const n = parseFloat(s);
  return n;
}
