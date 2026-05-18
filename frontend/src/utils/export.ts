import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

export type ExportRow = {
  fecha: string;
  comercio: string;
  categoria: string;
  monto: number;
  created_at?: string;
  /** ISO 4217-style code or currency symbol to write in the "Moneda" column. */
  moneda?: string;
};

/** Escape a value for safe CSV inclusion. Quotes the field whenever it
 *  contains the active delimiter, a quote, or a line break. */
function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  if (/[";\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildCsv(rows: ExportRow[]): string {
  // Universal Finance CSV — column order designed for direct import into
  // Excel (LATAM/ES locale), Google Sheets, Numbers, QuickBooks, Spendee,
  // Wallet, Mint, etc.
  //
  // We use SEMICOLON (;) as the field separator instead of comma so Excel
  // in Spanish / Latin-American locales (where the comma is the decimal
  // separator) automatically splits the rows into columns when the user
  // double-clicks the .csv file — no "Text to Columns" wizard needed.
  //
  // The leading `sep=;` line is a hint Excel reads to force the parser to
  // use semicolons regardless of the user's regional setting. Google
  // Sheets, Numbers and LibreOffice politely ignore it.
  const SEP = ";";
  const header = ["Fecha", "Comercio", "Categoría", "Monto", "Moneda"];
  const lines = [
    "sep=" + SEP,
    header.join(SEP),
  ];
  for (const r of rows) {
    lines.push(
      [
        csvEscape(r.fecha),
        csvEscape(r.comercio),
        csvEscape(r.categoria),
        csvEscape(typeof r.monto === "number" ? r.monto.toFixed(2) : r.monto),
        csvEscape(r.moneda || ""),
      ].join(SEP)
    );
  }
  // Excel-friendly UTF-8 BOM so non-ASCII (acentos, kanji) opens correctly.
  // Use CRLF line endings — required by Excel on Windows to recognise the
  // `sep=;` hint and to split rows reliably across all spreadsheet apps.
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}

function todayStamp(): string {
  const d = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

/**
 * Native export: writes the CSV to the cache directory, then opens the
 * platform Share sheet so the user can save / send the file anywhere
 * (Files app, Drive, email, AirDrop, etc.).
 */
async function exportNative(csv: string, fileName: string): Promise<void> {
  const dir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!dir) throw new Error("No writable directory available");
  const uri = `${dir}${fileName}`;
  await FileSystem.writeAsStringAsync(uri, csv, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error("Sharing not available on this device");
  // Pass clean metadata to the OS share sheet so email / messaging apps
  // render the attachment with a recognisable name + a polished subject
  // line instead of a giant inline preview of the raw CSV bytes.
  await Sharing.shareAsync(uri, {
    // Use the spreadsheet MIME-type alias so Gmail, Outlook, Drive and
    // WhatsApp all show a "spreadsheet" thumbnail rather than a raw text
    // preview that crushes the e-mail body.
    mimeType: "text/csv",
    // iOS Uniform Type Identifier: declares the file as a
    // comma-separated-values document — required for native QuickLook
    // previews on iOS / macOS Mail.
    UTI: "public.comma-separated-values-text",
    // What the user sees as the share-sheet title AND as the e-mail
    // subject when they pick Mail / Gmail / Outlook.
    dialogTitle: `Mis Gastos — ${fileName}`,
  });
}

/**
 * Web export: triggers a browser download via a temporary <a> element.
 */
function exportWeb(csv: string, fileName: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w: any = globalThis as any;
  const url = w.URL?.createObjectURL?.(blob);
  if (!url) throw new Error("URL.createObjectURL not available");
  const a = w.document?.createElement?.("a");
  if (!a) throw new Error("DOM not available");
  a.href = url;
  a.download = fileName;
  w.document.body.appendChild(a);
  a.click();
  w.document.body.removeChild(a);
  w.URL.revokeObjectURL(url);
}

export async function exportExpensesCsv(rows: ExportRow[]): Promise<void> {
  const csv = buildCsv(rows);
  const fileName = `gastos_${todayStamp()}.csv`;
  if (Platform.OS === "web") {
    exportWeb(csv, fileName);
    return;
  }
  await exportNative(csv, fileName);
}
