/**
 * Integer money mask for the budget field. Always uses "." as the thousands
 * separator regardless of the user's UI language, and never inserts decimals.
 *
 *   typed "47000"       → "47.000"
 *   typed "4700000"     → "4.700.000"
 *   typed "47.000"      → "47.000"   (re-apply on already-masked value)
 *   typed ""            → ""
 *
 * The display always represents a whole integer; decimal characters that
 * sneak in (".", ",") are ignored.
 */
export function maskInteger(raw: string): string {
  if (raw == null) return "";
  // Keep digits only; drop any thousand separators OR decimal attempts.
  let digits = "";
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") digits += ch;
  }
  if (!digits) return "";
  // Strip leading zeros (keep one if the number is literally "0").
  digits = digits.replace(/^0+(?=\d)/, "");
  if (digits === "") digits = "0";
  // Insert "." every 3 digits from the right.
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Inverse: parse a masked integer like "47.000" back into a JS number. */
export function unmaskInteger(masked: string): number {
  if (!masked) return NaN;
  const digits = masked.replace(/\D+/g, "");
  if (!digits) return NaN;
  return parseInt(digits, 10);
}

/**
 * Format a whole number with "." thousands for read-only display, e.g.
 *   formatIntegerMoney(47000) → "$47.000"
 */
export function formatIntegerMoney(value: number): string {
  const n = Math.round(Number.isFinite(value) ? value : 0);
  return `$${maskInteger(String(Math.abs(n))) || "0"}`;
}
