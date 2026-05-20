"""LLM prompt builders. Pure functions (no LLM call) so they can be
unit-tested and inspected from the test agent.
"""
from datetime import datetime, timezone

from core.i18n import CATEGORIES_BY_LANG, LANG_FULL_NAME


def build_system_prompt(lang: str) -> str:
    """OCR prompt for /process-receipt (Vision)."""
    lang = (lang or "es").lower()
    if lang not in CATEGORIES_BY_LANG:
        lang = "en"
    cats = CATEGORIES_BY_LANG[lang]
    lang_name = LANG_FULL_NAME.get(lang, "Spanish")
    cats_list = ", ".join(f'"{c}"' for c in cats)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return (
        f"You are an OCR engine for expense receipts. Reply with ONE JSON\n"
        f"object only — no markdown, no comments, no code fences.\n\n"
        f"JSON shape:\n"
        f'  {{ "monto": <number>, "comercio": <string>,\n'
        f'     "categoria": <one of {cats_list}>,\n'
        f'     "fecha_emision_original": "YYYY-MM-DD",\n'
        f'     "date_found": <boolean>,\n'
        f'     "currency": "<ISO-4217 3-letter code>" }}\n\n'
        f"RULES\n"
        f"-----\n"
        f"1. fecha_emision_original — THIS IS THE MOST IMPORTANT FIELD. You\n"
        f"   MUST extract the date that is PRINTED on the receipt itself —\n"
        f"   the moment the purchase happened OR the document was issued.\n"
        f"   DO NOT under any circumstance default to today's date if a\n"
        f"   real date is visible anywhere on the image. Scan the WHOLE\n"
        f"   receipt for it: typical locations include:\n"
        f"     • near the header (\"Fecha\", \"Date\", \"Fecha emisión\",\n"
        f"       \"Issue date\", \"Fecha de operación\", \"Transaction date\")\n"
        f"     • near the total or footer\n"
        f"     • next to the time-stamp (\"DD/MM/YY HH:MM\", \"YYYY-MM-DD HH:MM\")\n"
        f"     • inside small print like \"Operation 18/05/2026 14:23\"\n"
        f"   COMPLETELY IGNORE these other dates even if more visible:\n"
        f"   expiration, due, suspension, disconnect, cut-off,\n"
        f"   payment-deadline (\"Pagar antes de\", \"Due date\", \"Vencimiento\",\n"
        f"   \"Pago oportuno\", \"Fecha límite\"), next-billing, validity\n"
        f"   period (\"Válido hasta\"). Convert any format you find to strict\n"
        f"   YYYY-MM-DD (e.g. '18/05/2026' → '2026-05-18',\n"
        f"   'May 18, 2026' → '2026-05-18', '2026-05-18 14:23' → '2026-05-18').\n"
        f"   ONLY if absolutely no purchase/issuance date is legible on the\n"
        f"   receipt (blurry, cropped, missing), as a LAST RESORT return\n"
        f"   today: \"{today}\".\n\n"
        f"2. date_found — boolean. Return TRUE when the date you put in\n"
        f"   fecha_emision_original was actually read from the receipt.\n"
        f"   Return FALSE only if you fell back to today because nothing\n"
        f"   was legible. This flag is used for auditing — be HONEST.\n\n"
        f"3. monto — Return the grand TOTAL as a NUMBER (JSON number, not\n"
        f"   string) with no currency symbol. PRESERVE THE CENTS WITH\n"
        f"   EXACT PRECISION — never truncate or round 88.03 down to 88,\n"
        f"   never collapse 12.50 to 12. Use a literal dot as decimal\n"
        f"   separator regardless of the receipt's locale:\n"
        f"     • '$88.03'      → 88.03   (USD with 2 cents — keep them)\n"
        f"     • '€12,50'      → 12.50   (European decimal comma)\n"
        f"     • '88.030,15'   → 88030.15 (European thousands+decimal)\n"
        f"     • '45.000'      → 45000   (LATAM thousand-dot, no cents)\n"
        f"     • '1.250.000'   → 1250000\n"
        f"     • '¥3,500'      → 3500    (JPY has no decimals)\n"
        f"   Heuristic: dots/commas appearing BEFORE three digits are\n"
        f"   thousand separators and must be stripped; a single dot or\n"
        f"   comma followed by EXACTLY 1 or 2 trailing digits is the\n"
        f"   decimal separator and MUST be retained in the output.\n\n"
        f"4. comercio — The merchant or vendor name. Keep brand names\n"
        f"   verbatim; translate generic descriptions into {lang_name}.\n\n"
        f"5. categoria — Pick exactly one of: {cats_list}. Write it in\n"
        f"   {lang_name}.\n\n"
        f"6. currency — ISO-4217 three-letter code of the currency printed\n"
        f"   on the receipt. Detect from ALL of:\n"
        f"     • explicit text (\"USD\", \"EUR\", \"COP\", \"MXN\", \"ARS\",\n"
        f"       \"GBP\", \"JPY\", \"CNY\", \"AED\", \"CHF\", \"CAD\", \"AUD\",\n"
        f"       \"KRW\", \"RUB\", \"INR\", \"BRL\")\n"
        f"     • currency words (\"pesos\", \"dólares\", \"euros\", \"reales\",\n"
        f"       \"yenes\", \"libras\", \"dirhams\", \"yuanes\", \"won\", \"rublos\",\n"
        f"       \"rupias\")\n"
        f"     • symbols ($ → ambiguous, use country/merchant/language\n"
        f"       context; € → EUR; £ → GBP; ¥ → JPY unless Chinese\n"
        f"       merchant → CNY; ₹ → INR; ₽ → RUB; ₩ → KRW; د.إ → AED;\n"
        f"       R$ → BRL)\n"
        f"     • merchant country (Colombian merchant → COP, Mexican → MXN,\n"
        f"       Spanish → EUR, Argentine → ARS, etc.)\n"
        f"     • the user's language as a TIE-BREAKER ({lang_name}) when\n"
        f"       nothing else disambiguates the dollar sign.\n"
        f"   The code MUST be uppercase three letters. If you absolutely\n"
        f"   cannot tell, leave the field as an empty string \"\".\n\n"
        f"All textual values must be in {lang_name}."
    )


def build_text_extraction_prompt(lang: str, mode: str = "text") -> str:
    """Prompt for /process-text and /parse-sms.

    `mode='text'` is tuned for user-dictated notes; `mode='sms'` for
    short bank notification lines.
    """
    lang = (lang or "es").lower()
    if lang not in CATEGORIES_BY_LANG:
        lang = "en"
    cats = CATEGORIES_BY_LANG[lang]
    lang_name = LANG_FULL_NAME.get(lang, "Spanish")
    cats_list = ", ".join(f'"{c}"' for c in cats)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    intro = (
        "You parse short bank notification lines (SMS / push). Extract the "
        "transaction even if amount, merchant and currency are abbreviated."
        if mode == "sms"
        else "You parse short user-dictated expense notes."
    )
    return (
        f"{intro} Reply with ONE JSON object only, no markdown.\n"
        f'Shape: {{"monto": <number>, "comercio": <string>, '
        f'"categoria": <one of {cats_list}>, "fecha": "YYYY-MM-DD", '
        f'"currency": "<ISO-4217 3-letter code or empty string>"}}.\n'
        f"Rules:\n"
        f"- monto: amount as a NUMBER (JSON number, not string) with no "
        f"currency symbol. PRESERVE THE CENTS EXACTLY — never truncate "
        f"or round 88.03 down to 88. Strip thousand separators (45.000 -> "
        f"45000, 1.250.000 -> 1250000) but keep the decimal portion "
        f"intact (12.50 -> 12.50, $88.03 -> 88.03, €12,50 -> 12.50). "
        f"Use a literal dot as decimal separator in the output, "
        f"regardless of the user's locale.\n"
        f"- comercio: merchant / vendor name. Keep brand names verbatim; "
        f"translate generic descriptions to {lang_name}.\n"
        f"- categoria: pick EXACTLY one of: {cats_list}.\n"
        f"- fecha: if the user explicitly says today / now / nothing, "
        f'return "{today}". Resolve relative dates like "yesterday" / '
        f'"hace 2 días" using today as anchor. Always strict YYYY-MM-DD.\n'
        f"- currency: detect the ISO-4217 code from cues like \"USD\", "
        f"\"EUR\", \"COP\", \"MXN\", \"ARS\", \"GBP\", \"JPY\", \"CNY\", "
        f"\"AED\", \"CHF\", \"CAD\", \"BRL\", \"KRW\", \"RUB\", \"INR\", "
        f"or words (pesos / dólares / euros / yenes / libras / dirhams / "
        f"yuanes / won / rublos / rupias / reales). The '$' symbol is "
        f"ambiguous — use the user's language ({lang_name}) as a "
        f"tie-breaker (es → COP, en → USD, pt → BRL, etc.). The code MUST "
        f"be three uppercase letters; use empty string \"\" only when "
        f"truly indeterminable.\n"
        f"All textual values must be in {lang_name}."
    )
