from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import json
import logging
import re
import hashlib
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime, timezone
import httpx

from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection (used only for budget settings)
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

EMERGENT_LLM_KEY = os.environ.get('EMERGENT_LLM_KEY')
SUPABASE_URL = os.environ.get('SUPABASE_URL', '').rstrip('/')
SUPABASE_KEY = os.environ.get('SUPABASE_KEY', '')

app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


# ---------- Models ----------
class Gasto(BaseModel):
    id: Optional[int] = None
    monto: float
    comercio: str
    categoria: str
    fecha: str  # YYYY-MM-DD


class ProcessReceiptRequest(BaseModel):
    image_base64: str
    lang: Optional[str] = "es"


class BudgetUpdate(BaseModel):
    monthly_budget: float


# ---------- Supabase helpers ----------
def _supabase_headers():
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


async def supabase_insert_gasto(gasto: dict) -> dict:
    url = f"{SUPABASE_URL}/rest/v1/gastos"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.post(url, json=gasto, headers=_supabase_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase insert error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    data = r.json()
    return data[0] if isinstance(data, list) and data else data


async def supabase_list_gastos() -> List[dict]:
    url = f"{SUPABASE_URL}/rest/v1/gastos?select=*&order=fecha.desc,created_at.desc"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.get(url, headers=_supabase_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase list error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    return r.json()


async def supabase_delete_gasto(created_at: str) -> int:
    from urllib.parse import quote
    url = f"{SUPABASE_URL}/rest/v1/gastos?created_at=eq.{quote(created_at, safe='')}"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.delete(url, headers=_supabase_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase delete error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    data = r.json() if r.text else []
    return len(data) if isinstance(data, list) else 0


async def supabase_delete_gasto_by_id(row_id) -> int:
    """Delete a row from `gastos` using its primary key `id`. Preferred over
    created_at since it's an indexed primary key lookup."""
    url = f"{SUPABASE_URL}/rest/v1/gastos?id=eq.{row_id}"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.delete(url, headers=_supabase_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase delete-by-id error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    data = r.json() if r.text else []
    return len(data) if isinstance(data, list) else 0


async def supabase_update_gasto(created_at: str, patch: dict) -> dict:
    from urllib.parse import quote
    url = f"{SUPABASE_URL}/rest/v1/gastos?created_at=eq.{quote(created_at, safe='')}"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.patch(url, json=patch, headers=_supabase_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase update error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    data = r.json() if r.text else []
    return data[0] if isinstance(data, list) and data else {}


CATEGORIES_BY_LANG = {
    "en": ["Food", "Transport", "Shopping", "Entertainment", "Services", "Health", "Education", "Home", "Travel", "Others"],
    "es": ["Comida", "Transporte", "Compras", "Entretenimiento", "Servicios", "Salud", "Educación", "Hogar", "Viajes", "Otros"],
    "fr": ["Alimentation", "Transport", "Achats", "Loisirs", "Services", "Santé", "Éducation", "Maison", "Voyages", "Autres"],
    "de": ["Essen", "Transport", "Einkaufen", "Unterhaltung", "Dienstleistungen", "Gesundheit", "Bildung", "Zuhause", "Reisen", "Sonstiges"],
    "pt": ["Comida", "Transporte", "Compras", "Entretenimento", "Serviços", "Saúde", "Educação", "Casa", "Viagens", "Outros"],
    "it": ["Cibo", "Trasporto", "Shopping", "Intrattenimento", "Servizi", "Salute", "Istruzione", "Casa", "Viaggi", "Altri"],
    "ja": ["食事", "交通", "買い物", "娯楽", "サービス", "健康", "教育", "家庭", "旅行", "その他"],
    "zh": ["餐饮", "交通", "购物", "娱乐", "服务", "健康", "教育", "家居", "旅行", "其他"],
    "ko": ["식사", "교통", "쇼핑", "엔터테인먼트", "서비스", "건강", "교육", "가정", "여행", "기타"],
    "ru": ["Еда", "Транспорт", "Покупки", "Развлечения", "Услуги", "Здоровье", "Образование", "Дом", "Путешествия", "Прочее"],
}

LANG_FULL_NAME = {
    "en": "English", "es": "Spanish", "fr": "French", "de": "German",
    "pt": "Portuguese", "it": "Italian", "ja": "Japanese", "zh": "Chinese (Simplified)",
    "ko": "Korean", "ru": "Russian",
}


def build_system_prompt(lang: str) -> str:
    lang = (lang or "es").lower()
    if lang not in CATEGORIES_BY_LANG:
        lang = "en"
    cats = CATEGORIES_BY_LANG[lang]
    lang_name = LANG_FULL_NAME.get(lang, "Spanish")
    cats_list = ", ".join(f'"{c}"' for c in cats)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return (
        f"You extract structured data from expense receipts and screenshots.\n"
        f"Reply EXCLUSIVELY with a single valid JSON object — no markdown, no\n"
        f"prose, no comments, no code fences.\n\n"
        f"CRITICAL — DATE RULE (applies to the fecha_emision_original field):\n"
        f"Under no circumstances return the expiration, due, suspension,\n"
        f"disconnect or cut-off date. You must strictly locate the invoice\n"
        f"issuance / generation date (the day the document was created or\n"
        f"the transaction took place). Check the header of the document and\n"
        f"the area near the total amount. If multiple dates are visible,\n"
        f"the issue date is the only valid answer; every other date MUST be\n"
        f"discarded. If you genuinely cannot find an issue date anywhere on\n"
        f"the receipt, return today: \"{today}\".\n\n"
        f"REQUIRED FIELDS\n"
        f"---------------\n"
        f"- monto: number (float). Total amount on the receipt, no currency\n"
        f"  symbol. If multiple totals exist, prefer the grand TOTAL.\n"
        f"  AMOUNT PARSING — VERY IMPORTANT:\n"
        f"    • Dots in numbers like '45.000', '1.250.000', '12.500' are\n"
        f"      THOUSAND SEPARATORS, NOT decimals. Strip them and return the\n"
        f"      whole integer:\n"
        f"          '45.000'      → 45000\n"
        f"          '1.250.000'   → 1250000\n"
        f"          '12.500'      → 12500\n"
        f"    • A dot is ONLY a decimal point when it is followed by exactly\n"
        f"      ONE OR TWO digits AND no further dot appears after it. So\n"
        f"      '$ 12.50' → 12.50  (true cents),  but '$ 12.500' → 12500.\n"
        f"    • Commas can also be thousand separators ('45,000' → 45000) or\n"
        f"      decimal separators ('12,50' → 12.50). Use the same heuristic:\n"
        f"      ',XX' or ',X' at the end = decimal; ',XXX' = thousands.\n"
        f"    • When in doubt (typical LATAM/European pricing), assume dots\n"
        f"      and commas BEFORE three digits are thousand separators and\n"
        f"      drop them. NEVER return values like 45.0 or 1.25 for an\n"
        f"      amount that was originally written as '45.000' or '1.250'.\n"
        f"- comercio: string. Merchant / vendor name. Translate descriptive\n"
        f"  generic names (e.g. 'Coffee Shop' → its {lang_name} equivalent),\n"
        f"  but ALWAYS keep brand names and proper nouns AS-IS (Starbucks,\n"
        f"  Amazon, Uber, McDonald's, etc.).\n"
        f"- categoria: string. MUST be one of exactly: {cats_list}.\n"
        f"- fecha_emision_original: string in STRICT YYYY-MM-DD format. This\n"
        f"  is the ISSUANCE / GENERATION date defined by the CRITICAL rule\n"
        f"  at the top of this message. Follow the rules below.\n\n"
        f"DATE EXTRACTION — READ CAREFULLY (this is the most critical field)\n"
        f"-------------------------------------------------------------------\n"
        f"1. PRIORITY — choose the ORIGINAL ISSUE / GENERATION date of the\n"
        f"   document (the day the receipt was created or the transaction took\n"
        f"   place). This is the only date you may return.\n\n"
        f"2. STRICTLY IGNORE the following dates even if they appear in larger\n"
        f"   typeface or near the total. These are NOT the date we want:\n"
        f"     • Fecha de vencimiento / Fecha límite de pago / Pagar antes de\n"
        f"     • Fecha de corte / Fecha de suspensión / Fecha de desconexión\n"
        f"     • Próxima factura / Próximo pago / Periodo siguiente\n"
        f"     • Due date / Payment due / Pay before / Suspension date /\n"
        f"       Disconnect date / Cut-off date / Next bill / Next payment\n"
        f"     • Fälligkeitsdatum / Zahlungsfrist / Échéance / Scadenza /\n"
        f"       Data de vencimento / 支払期限 / 결제 마감일\n"
        f"   If the receipt shows BOTH an issue date AND a due/suspension date,\n"
        f"   ALWAYS pick the issue date and discard the rest.\n\n"
        f"3. PREFERRED LABELS (in order of priority) — return the date that\n"
        f"   follows one of these:\n"
        f"     • Spanish: 'Fecha de emisión', 'Fecha de generación',\n"
        f"       'Fecha de expedición', 'Fecha de factura', 'F. Factura',\n"
        f"       'F. Emisión', 'Emisión', 'Emitido', 'Fecha del documento',\n"
        f"       'Fecha de la transacción', 'Fecha de la operación', 'Fecha'\n"
        f"       (only when no more specific label exists)\n"
        f"     • English: 'Issue Date', 'Date Issued', 'Invoice Date',\n"
        f"       'Bill Date', 'Document Date', 'Transaction Date',\n"
        f"       'Trans. Date', 'Posted', 'Order Date', 'Date'\n"
        f"     • Other languages: 'Rechnungsdatum', 'Datum', 'Date d'émission',\n"
        f"       'Date de facture', 'Data fattura', 'Data emissione',\n"
        f"       'Data de emissão', '請求日', '発行日', '日付',\n"
        f"       '발행일', '청구일', '날짜', '开票日期', '日期', 'Дата выдачи',\n"
        f"       'Дата'\n"
        f"   The date usually appears AFTER one of these labels, sometimes\n"
        f"   after a colon, dash or space. If no label is present, prefer the\n"
        f"   date placed in the header of the receipt over any date placed\n"
        f"   near the footer or near payment instructions.\n\n"
        f"4. NUMERIC PATTERNS to detect anywhere in the image:\n"
        f"     • DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY\n"
        f"     • MM/DD/YYYY, MM-DD-YYYY (US-style)\n"
        f"     • YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD\n"
        f"     • Two-digit year shorthand: DD/MM/YY → assume 20YY\n"
        f"   For ambiguous formats (e.g. 05/06/2026) use these heuristics:\n"
        f"     - If the merchant is clearly European/Latin American or the\n"
        f"       receipt language is Spanish/Portuguese/French/German/Italian,\n"
        f"       interpret as DD/MM/YYYY.\n"
        f"     - If the merchant is clearly US-based or the receipt is in\n"
        f"       English, interpret as MM/DD/YYYY.\n\n"
        f"5. TEXTUAL DATES — convert OBLIGATORILY to YYYY-MM-DD:\n"
        f"     • '18 de mayo de 2026'      → '2026-05-18'\n"
        f"     • '18 mayo 2026'             → '2026-05-18'\n"
        f"     • 'May 18, 2026'             → '2026-05-18'\n"
        f"     • '18 May 2026', '18-May-26' → '2026-05-18'\n"
        f"     • '令和8年5月18日'           → '2026-05-18'\n"
        f"   Month names in any supported language must be parsed correctly.\n\n"
        f"6. FALLBACK — ABSOLUTE LAST RESORT.\n"
        f"   Only when the receipt is genuinely unreadable (blurred beyond\n"
        f"   recognition, severely cropped, or contains zero numeric/textual\n"
        f"   date evidence after a complete scan) you may use today's date:\n"
        f"   \"{today}\".\n"
        f"   Never invent a date. Never default to today if ANY issue-date\n"
        f"   evidence exists on the image. Never copy the date from this\n"
        f"   prompt. Never return a due/suspension date.\n\n"
        f"   The date usually appears AFTER one of these labels, sometimes\n"
        f"   after a colon, dash or space.\n\n"
        f"3. NUMERIC PATTERNS to detect anywhere in the image:\n"
        f"     • DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY\n"
        f"     • MM/DD/YYYY, MM-DD-YYYY (US-style)\n"
        f"     • YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD\n"
        f"     • Two-digit year shorthand: DD/MM/YY → assume 20YY\n"
        f"   For ambiguous formats (e.g. 05/06/2026) use these heuristics:\n"
        f"     - If the merchant is clearly European/Latin American or the\n"
        f"       receipt language is Spanish/Portuguese/French/German/Italian,\n"
        f"       interpret as DD/MM/YYYY.\n"
        f"     - If the merchant is clearly US-based or the receipt is in\n"
        f"       English, interpret as MM/DD/YYYY.\n\n"
        f"4. TEXTUAL DATES — convert OBLIGATORILY to YYYY-MM-DD:\n"
        f"     • '18 de mayo de 2026'      → '2026-05-18'\n"
        f"     • '18 mayo 2026'             → '2026-05-18'\n"
        f"     • 'May 18, 2026'             → '2026-05-18'\n"
        f"     • '18 May 2026', '18-May-26' → '2026-05-18'\n"
        f"     • '令和8年5月18日'           → '2026-05-18'\n"
        f"   Month names in any supported language must be parsed correctly.\n\n"
        f"5. FALLBACK — ABSOLUTE LAST RESORT.\n"
        f"   Only when the receipt is genuinely unreadable (blurred beyond\n"
        f"   recognition, severely cropped, or contains zero numeric/textual\n"
        f"   date evidence after a complete scan) you may use today's date:\n"
        f"   \"{today}\".\n"
        f"   Never invent a date. Never default to today if ANY date evidence\n"
        f"   exists on the image. Never copy the date from this prompt.\n\n"
        f"OUTPUT LANGUAGE\n"
        f"---------------\n"
        f"All textual values (comercio, categoria) must be written in\n"
        f"{lang_name}.\n\n"
        f"OUTPUT EXAMPLE (illustrative shape only — do NOT copy these values):\n"
        f"{{\"monto\": 25.50, \"comercio\": \"Starbucks\", "
        f"\"categoria\": \"{cats[0]}\", \"fecha_emision_original\": \"{today}\"}}"
    )


# Legacy alias retained for backwards compatibility with any other call sites.
VISION_SYSTEM_PROMPT = build_system_prompt("es")


def _parse_json_from_llm(text: str) -> dict:
    text = text.strip()
    # Remove ```json fences if present
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    # Extract first JSON object
    match = re.search(r"\{[\s\S]*\}", text)
    if match:
        text = match.group(0)
    return json.loads(text)


def _normalize_monto(raw) -> float:
    """Convert the LLM's "monto" into a sensible number, defensively.

    Common pitfall: in many LATAM/European receipts the integer amount uses
    "." as a thousand separator, so '44.995' (forty-four thousand nine
    hundred ninety-five pesos) gets emitted by the model as the float
    44.995 (forty-four point nine nine five). We detect that pattern and
    rescue it.

    Rules:
      • If raw is a string containing digits and ONE OR MORE dots/commas,
        we strip the thousand separators using the standard locale heuristic
        (last separator with exactly 1 or 2 trailing digits → decimal; any
        other separator → thousand).
      • If raw is a float of the form X.YYY where YYY is exactly 3 digits
        AND the resulting integer ≥ 1000, we assume it was a thousands-dot
        artefact and multiply by 1000.
      • Negatives and non-numerics fall back to 0.0.
    """
    # --- String path (the LLM sometimes returns "monto": "45.000") ---
    if isinstance(raw, str):
        s = raw.strip().replace(" ", "")
        if not s:
            return 0.0
        # Keep only digits, ".", ","
        s = re.sub(r"[^\d.,-]", "", s)
        if not s or s in {".", ",", "-"}:
            return 0.0
        # Find the LAST separator. If it has 1 or 2 trailing digits → decimal.
        last_sep = max(s.rfind("."), s.rfind(","))
        if last_sep == -1:
            try:
                return float(s)
            except Exception:
                return 0.0
        tail = s[last_sep + 1:]
        if len(tail) in (1, 2) and tail.isdigit():
            # Decimal separator → drop the other ones as thousands.
            decimal = "." + tail
            integer = re.sub(r"[.,]", "", s[:last_sep])
            try:
                return float(integer + decimal)
            except Exception:
                return 0.0
        # Otherwise every separator is a thousand separator → strip all.
        digits = re.sub(r"[.,]", "", s)
        try:
            return float(digits)
        except Exception:
            return 0.0

    # --- Numeric path (the LLM returned a JSON number) ---
    try:
        n = float(raw)
    except Exception:
        return 0.0
    if n < 0:
        return 0.0
    # Heuristic: floats with EXACTLY 3 decimal digits (e.g. 44.995, 1.250)
    # and a small integer part are almost always misparsed thousand
    # separators on LATAM/European receipts. Promote to ×1000 integer.
    s = f"{n:.10f}".rstrip("0").rstrip(".")
    if "." in s:
        int_part, dec_part = s.split(".")
        if len(dec_part) == 3 and int_part.isdigit() and 1 <= int(int_part) <= 999:
            return float(int_part + dec_part)
    return n


def _ensure_jpeg_base64(image_base64: str) -> str:
    """Re-encode whatever image the client sent us into a plain JPEG base64
    string. OpenAI's vision endpoint only accepts ['png', 'jpeg', 'gif',
    'webp'], so iPhone HEIC/HEIF captures fail without this conversion.

    Returns the base64 STRING (no data:URL prefix). Falls back to the
    original input if Pillow can't decode it (very rare).
    """
    try:
        import base64 as _b64
        from io import BytesIO
        from PIL import Image, ImageOps

        raw = _b64.b64decode(image_base64, validate=False)
        img = Image.open(BytesIO(raw))
        img = ImageOps.exif_transpose(img)
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGB")
        # Bound the resolution so OpenAI doesn't choke on huge phone photos
        # while keeping enough detail to read tiny receipt text.
        img.thumbnail((1800, 1800), Image.Resampling.LANCZOS)
        buf = BytesIO()
        img.save(buf, format="JPEG", quality=88, optimize=True)
        out = _b64.b64encode(buf.getvalue()).decode("ascii")
        logger.info(
            "image normalized: %d B raw → %d B jpeg (%dx%d)",
            len(raw), len(buf.getvalue()), img.size[0], img.size[1],
        )
        return out
    except Exception as e:
        logger.warning(f"_ensure_jpeg_base64 fallback (passthrough): {e}")
        return image_base64


async def extract_receipt_data(image_base64: str, lang: str = "es") -> dict:
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="EMERGENT_LLM_KEY no configurado")

    system_prompt = build_system_prompt(lang)
    cats = CATEGORIES_BY_LANG.get(lang.lower() if lang else "es", CATEGORIES_BY_LANG["es"])
    fallback_other = cats[-1]
    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    # Fingerprint of the prompt so we can verify in logs which version is in use.
    prompt_hash = hashlib.sha1(system_prompt.encode("utf-8")).hexdigest()[:10]
    logger.info(
        "extract_receipt_data lang=%s today=%s prompt_len=%d prompt_sha=%s",
        lang, today_iso, len(system_prompt), prompt_hash,
    )

    # Use a stable session prefix + fresh timestamp so emergentintegrations
    # never reuses a cached completion from a previous prompt version.
    session_id = f"receipt-v2-{datetime.now(timezone.utc).timestamp()}"
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=session_id,
        system_message=system_prompt,
    ).with_model("openai", "gpt-4o-mini")

    # Always re-encode to JPEG before sending to OpenAI Vision, so HEIC /
    # HEIF / TIFF / oversized phone captures don't get rejected.
    image_base64 = _ensure_jpeg_base64(image_base64)

    image = ImageContent(image_base64=image_base64)
    msg = UserMessage(
        text=(
            "Analyze this receipt/screenshot and return ONLY a JSON object with "
            "fields: monto, comercio, categoria, fecha_emision_original. "
            "CRITICAL: Under no circumstances return the expiration, due, or "
            "suspension date. You must strictly locate the invoice issuance / "
            "generation date. Check the header or near the total amount. If "
            f"not found, return {today_iso}. "
            "Output every value translated to the user's language for "
            "comercio/categoria; the date MUST be in strict YYYY-MM-DD format."
        ),
        file_contents=[image],
    )
    raw = await chat.send_message(msg)
    logger.info(f"LLM raw response (lang={lang}): {raw}")

    try:
        data = _parse_json_from_llm(str(raw))
    except Exception as e:
        logger.error(f"Failed to parse LLM JSON: {e} | raw={raw}")
        raise HTTPException(status_code=422, detail="No se pudo interpretar la respuesta de la IA")

    monto = _normalize_monto(data.get("monto", 0))

    comercio = str(data.get("comercio", "Unknown")).strip() or "Unknown"
    categoria = str(data.get("categoria", fallback_other)).strip() or fallback_other
    # The model is now instructed to return the issuance date under the key
    # `fecha_emision_original`. We still accept legacy "fecha" responses for
    # backwards compatibility with older prompt versions.
    fecha = str(
        data.get("fecha_emision_original")
        or data.get("fecha")
        or ""
    ).strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", fecha):
        fecha = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    return {
        "monto": monto,
        "comercio": comercio,
        "categoria": categoria,
        "fecha": fecha,
    }


# ---------- Routes ----------
@api_router.get("/")
async def root():
    return {"status": "ok", "service": "gastos-api"}


@api_router.post("/process-receipt")
async def process_receipt(req: ProcessReceiptRequest):
    if not req.image_base64:
        raise HTTPException(status_code=400, detail="image_base64 requerido")
    b64 = req.image_base64
    if b64.startswith("data:"):
        b64 = b64.split(",", 1)[-1]

    extracted = await extract_receipt_data(b64, lang=req.lang or "es")
    saved = await supabase_insert_gasto(extracted)
    return {"extracted": extracted, "saved": saved}


@api_router.get("/gastos")
async def list_gastos():
    rows = await supabase_list_gastos()
    return {"gastos": rows}


class DeleteGastoRequest(BaseModel):
    # Prefer "id" (primary key on the Supabase table). We keep created_at as
    # a fallback for older clients that haven't been updated yet.
    id: Optional[int] = None
    created_at: Optional[str] = None


class UpdateGastoRequest(BaseModel):
    created_at: str
    monto: Optional[float] = None
    comercio: Optional[str] = None
    categoria: Optional[str] = None
    fecha: Optional[str] = None


@api_router.post("/gastos/delete")
async def delete_gasto(payload: DeleteGastoRequest):
    if payload.id is not None:
        deleted = await supabase_delete_gasto_by_id(payload.id)
        return {"deleted": deleted, "by": "id"}
    if payload.created_at:
        deleted = await supabase_delete_gasto(payload.created_at)
        return {"deleted": deleted, "by": "created_at"}
    raise HTTPException(status_code=400, detail="id o created_at requerido")


@api_router.post("/gastos/update")
async def update_gasto(payload: UpdateGastoRequest):
    if not payload.created_at:
        raise HTTPException(status_code=400, detail="created_at requerido")
    patch: dict = {}
    if payload.monto is not None:
        patch["monto"] = float(payload.monto)
    if payload.comercio is not None:
        patch["comercio"] = str(payload.comercio).strip()
    if payload.categoria is not None:
        patch["categoria"] = str(payload.categoria).strip()
    if payload.fecha is not None:
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", payload.fecha):
            raise HTTPException(status_code=400, detail="fecha debe ser YYYY-MM-DD")
        patch["fecha"] = payload.fecha
    if not patch:
        raise HTTPException(status_code=400, detail="Nada que actualizar")
    updated = await supabase_update_gasto(payload.created_at, patch)
    return {"updated": updated}


@api_router.get("/budget")
async def get_budget():
    doc = await db.settings.find_one({"_id": "budget"}, {"_id": 0})
    if not doc:
        return {"monthly_budget": 500.0}
    return {"monthly_budget": float(doc.get("monthly_budget", 500.0))}


@api_router.post("/budget")
async def set_budget(payload: BudgetUpdate):
    if payload.monthly_budget < 0:
        raise HTTPException(status_code=400, detail="El presupuesto debe ser positivo")
    await db.settings.update_one(
        {"_id": "budget"},
        {"$set": {"monthly_budget": float(payload.monthly_budget)}},
        upsert=True,
    )
    return {"monthly_budget": float(payload.monthly_budget)}


@api_router.get("/summary")
async def get_summary():
    rows = await supabase_list_gastos()
    spent = 0.0
    for g in rows:
        try:
            spent += float(g.get("monto", 0) or 0)
        except Exception:
            pass

    budget_doc = await db.settings.find_one({"_id": "budget"}, {"_id": 0})
    budget = float(budget_doc.get("monthly_budget", 500.0)) if budget_doc else 500.0

    pct = (spent / budget * 100.0) if budget > 0 else 0.0
    return {
        "spent": round(spent, 2),
        "monthly_budget": budget,
        "percentage": round(pct, 2),
        "month": datetime.now(timezone.utc).strftime("%Y-%m"),
        "count": len(rows),
    }


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
