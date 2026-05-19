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


class ProcessTextRequest(BaseModel):
    """Payload for the voice / text expense flow. The client passes whatever
    the user typed or dictated (via the keyboard mic) and we delegate the
    extraction to GPT."""
    text: str
    lang: Optional[str] = "es"


class ParseSmsRequest(BaseModel):
    """Bank-notification simulator: the user pastes a short SMS-style line
    and we extract the financial fields out of it."""
    sms_text: str
    lang: Optional[str] = "es"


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
    "ar": ["طعام", "نقل", "تسوق", "ترفيه", "خدمات", "صحة", "تعليم", "منزل", "سفر", "أخرى"],
}

LANG_FULL_NAME = {
    "en": "English", "es": "Spanish", "fr": "French", "de": "German",
    "pt": "Portuguese", "it": "Italian", "ja": "Japanese", "zh": "Chinese (Simplified)",
    "ko": "Korean", "ru": "Russian", "ar": "Arabic",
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
        f"You are an OCR engine for expense receipts. Reply with ONE JSON\n"
        f"object only — no markdown, no comments, no code fences.\n\n"
        f"JSON shape:\n"
        f'  {{ "monto": <number>, "comercio": <string>,\n'
        f'     "categoria": <one of {cats_list}>,\n'
        f'     "fecha_emision_original": "YYYY-MM-DD" }}\n\n'
        f"RULES\n"
        f"-----\n"
        f"1. fecha_emision_original — ANALYZE THE RECEIPT AND RETURN ONLY THE\n"
        f"   PURCHASE OR ISSUANCE DATE (the day the document was created or\n"
        f"   the transaction happened). COMPLETELY IGNORE any expiration,\n"
        f"   due, suspension, disconnect, cut-off, payment-deadline or\n"
        f"   next-billing date. If the issuance date is not visible anywhere\n"
        f"   on the receipt, you MUST return today: \"{today}\".\n"
        f"   Convert any date format you find to strict YYYY-MM-DD\n"
        f"   (e.g. '18/05/2026' → '2026-05-18', 'May 18, 2026' → '2026-05-18').\n\n"
        f"2. monto — Return the grand TOTAL as a number with no currency\n"
        f"   symbol. Treat dots and commas appearing BEFORE 3 digits as\n"
        f"   thousand separators and strip them (e.g. '45.000' → 45000,\n"
        f"   '1.250.000' → 1250000). A separator is decimal ONLY when it\n"
        f"   is followed by 1 or 2 trailing digits (e.g. '12.50' → 12.50).\n\n"
        f"3. comercio — The merchant or vendor name. Keep brand names\n"
        f"   verbatim; translate generic descriptions into {lang_name}.\n\n"
        f"4. categoria — Pick exactly one of: {cats_list}. Write it in\n"
        f"   {lang_name}.\n\n"
        f"All textual values must be in {lang_name}."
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
    try:
        raw = await chat.send_message(msg)
    except Exception as e:
        # OpenAI Vision can reject malformed / tiny / unsupported images.
        # Surface a clean 502 to the client instead of crashing with 500 so
        # the mobile UI can show its localized "Could not read image" alert.
        logger.error(f"LLM call failed (lang={lang}): {e}")
        raise HTTPException(
            status_code=502,
            detail="LLM rejected the image. Please retry with a clearer receipt photo.",
        )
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


# ---------- Advanced AI helpers (text + SMS + advisor) ----------
def build_text_extraction_prompt(lang: str, mode: str = "text") -> str:
    """System prompt for free-text / SMS expense extraction.

    `mode='text'` is tuned for user-dictated notes ("Almuerzo en Subway por
    12.500 pesos"), `mode='sms'` for short bank notification lines.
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
        f'"categoria": <one of {cats_list}>, "fecha": "YYYY-MM-DD"}}.\n'
        f"Rules:\n"
        f"- monto: amount as a NUMBER with no currency symbol. Strip "
        f"thousand separators using locale rules (45.000 -> 45000, "
        f"1,200.50 -> 1200.50).\n"
        f"- comercio: merchant / vendor name. Keep brand names verbatim; "
        f"translate generic descriptions to {lang_name}.\n"
        f"- categoria: pick EXACTLY one of: {cats_list}.\n"
        f"- fecha: if the user says today / now / nothing, return "
        f'"{today}". Resolve relative dates like "yesterday" using today as '
        f"anchor. Always strict YYYY-MM-DD.\n"
        f"All textual values must be in {lang_name}."
    )


async def extract_from_text(text: str, lang: str = "es", mode: str = "text") -> dict:
    """Shared LLM round-trip for both /process-text and /parse-sms."""
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="EMERGENT_LLM_KEY no configurado")
    if not text or not text.strip():
        raise HTTPException(status_code=400, detail="text vacío")

    system_prompt = build_text_extraction_prompt(lang, mode=mode)
    session_id = f"{mode}-v1-{datetime.now(timezone.utc).timestamp()}"
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=session_id,
        system_message=system_prompt,
    ).with_model("openai", "gpt-4o-mini")

    try:
        raw = await chat.send_message(UserMessage(text=text.strip()))
    except Exception as e:
        logger.error(f"LLM {mode} call failed (lang={lang}): {e}")
        raise HTTPException(status_code=502, detail="LLM rejected the text.")

    logger.info(f"LLM {mode} raw (lang={lang}): {raw}")
    try:
        data = _parse_json_from_llm(str(raw))
    except Exception as e:
        logger.error(f"Failed to parse LLM JSON ({mode}): {e} | raw={raw}")
        raise HTTPException(status_code=422, detail="No se pudo interpretar la respuesta de la IA")

    monto = _normalize_monto(data.get("monto", 0))
    cats = CATEGORIES_BY_LANG.get(lang.lower() if lang else "es", CATEGORIES_BY_LANG["es"])
    fallback_other = cats[-1]
    comercio = str(data.get("comercio", "Unknown")).strip() or "Unknown"
    categoria = str(data.get("categoria", fallback_other)).strip() or fallback_other
    fecha = str(data.get("fecha") or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", fecha):
        fecha = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return {
        "monto": monto,
        "comercio": comercio,
        "categoria": categoria,
        "fecha": fecha,
    }


@api_router.post("/process-text")
async def process_text(req: ProcessTextRequest):
    extracted = await extract_from_text(req.text, lang=req.lang or "es", mode="text")
    saved = await supabase_insert_gasto(extracted)
    return {"extracted": extracted, "saved": saved}


@api_router.post("/parse-sms")
async def parse_sms(req: ParseSmsRequest):
    extracted = await extract_from_text(req.sms_text, lang=req.lang or "es", mode="sms")
    saved = await supabase_insert_gasto(extracted)
    return {"extracted": extracted, "saved": saved}


@api_router.get("/advice")
async def get_advice(lang: str = "es"):
    """Predictive AI advisor. Sends a compact spending summary to GPT-4o-mini
    and returns 1-3 short, warm sentences in the user's language.

    The endpoint always returns a 200 with deterministic metrics even when
    the LLM call fails (network / rate-limit) so the dashboard stays useful.
    """
    import calendar
    from collections import defaultdict

    rows = await supabase_list_gastos()
    now = datetime.now(timezone.utc)
    month_prefix = now.strftime("%Y-%m")
    month_rows = [r for r in rows if str(r.get("fecha", "")).startswith(month_prefix)]

    spent = 0.0
    cat_sums: dict = defaultdict(float)
    for r in month_rows:
        try:
            v = float(r.get("monto", 0) or 0)
            spent += v
            cat_sums[str(r.get("categoria", "Others"))] += v
        except Exception:
            pass

    budget_doc = await db.settings.find_one({"_id": "budget"}, {"_id": 0})
    budget = float(budget_doc.get("monthly_budget", 500.0)) if budget_doc else 500.0

    day = now.day
    days_in_month = calendar.monthrange(now.year, now.month)[1]
    days_remaining = max(days_in_month - day, 0)
    pace = (spent / day * days_in_month) if day > 0 else spent
    top_cats = sorted(cat_sums.items(), key=lambda x: -x[1])[:3]

    metrics = {
        "spent": round(spent, 2),
        "budget": round(budget, 2),
        "pace": round(pace, 2),
        "day_of_month": day,
        "days_in_month": days_in_month,
        "days_remaining": days_remaining,
        "transactions": len(month_rows),
        "top_categories": [{"name": c, "total": round(v, 2)} for c, v in top_cats],
    }

    if not EMERGENT_LLM_KEY or not month_rows:
        return {"advice": "", **metrics}

    lang_name = LANG_FULL_NAME.get((lang or "es").lower(), "Spanish")
    system_prompt = (
        f"You are a friendly personal-finance coach. Respond in {lang_name} "
        f"ONLY, with 1 to 3 short sentences (max 320 characters total). "
        f"Project linearly from the current pace and tell the user if they "
        f"will end the month over- or under-budget, by how many days or "
        f"by what amount. Mention the dominant spending category by name. "
        f"Close with ONE concrete, actionable suggestion. Start with a "
        f"single fitting emoji. No markdown, no headings, no lists — plain "
        f"sentences only."
    )
    user_summary = (
        f"Month so far: spent={spent:.2f}, budget={budget:.2f}. "
        f"Day {day} of {days_in_month}. Days remaining: {days_remaining}. "
        f"Projected month-end at current pace: {pace:.2f}. "
        f"Transactions: {len(month_rows)}. "
        f"Top categories: {', '.join(f'{c}={v:.0f}' for c, v in top_cats) or 'none'}."
    )

    try:
        session_id = f"advice-{now.timestamp()}"
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=session_id,
            system_message=system_prompt,
        ).with_model("openai", "gpt-4o-mini")
        raw = await chat.send_message(UserMessage(text=user_summary))
        advice = str(raw).strip().strip('"').strip("`")
    except Exception as e:
        logger.error(f"advice LLM error: {e}")
        advice = ""

    return {"advice": advice, **metrics}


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
