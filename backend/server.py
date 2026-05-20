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
    wallet_id: Optional[str] = None
    currency: Optional[str] = None


class BudgetUpdate(BaseModel):
    monthly_budget: float


class ProcessTextRequest(BaseModel):
    """Payload for the voice / text expense flow. The client passes whatever
    the user typed or dictated (via the keyboard mic) and we delegate the
    extraction to GPT."""
    text: str
    lang: Optional[str] = "es"
    wallet_id: Optional[str] = None
    currency: Optional[str] = None


class ParseSmsRequest(BaseModel):
    """Bank-notification simulator: the user pastes a short SMS-style line
    and we extract the financial fields out of it."""
    sms_text: str
    lang: Optional[str] = "es"
    wallet_id: Optional[str] = None
    currency: Optional[str] = None


class WalletCreate(BaseModel):
    """Payload to create a new wallet manually from Settings or auto when
    the user picks a region whose currency doesn't have a wallet yet."""
    name: str
    currency: str
    is_default: Optional[bool] = False


class WalletUpdate(BaseModel):
    name: Optional[str] = None
    is_default: Optional[bool] = None
    color: Optional[str] = None
    icon: Optional[str] = None


class ManualGastoCreate(BaseModel):
    """Body for `POST /api/gastos` — used when the user adds an expense
    manually (no OCR, no voice). We need the full set of fields here
    because nothing is inferred from a receipt.

    `monto` is enforced as a non-negative FLOAT so the field can carry
    decimal cents (12.50, 88.03, …) without truncation. Supabase's
    `gastos.monto` column is `numeric`/`double precision`, which round-
    trips floats exactly. We never coerce this to int."""
    monto: float = Field(..., ge=0, description="Non-negative decimal amount")
    comercio: str = Field(..., min_length=1, max_length=200)
    categoria: str = Field(..., min_length=1, max_length=80)
    fecha: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    wallet_id: str
    currency: str = Field(..., pattern=r"^[A-Z]{3}$")


# ---------- Supabase helpers ----------
def _supabase_headers():
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


async def supabase_insert_gasto(gasto: dict) -> dict:
    # Only send canonical columns to Supabase — extras like `date_found`
    # or `detected_currency` are internal AI metadata that never gets
    # persisted in the gastos table (they live in MongoDB via gasto_meta).
    payload = {
        "monto": float(gasto.get("monto", 0)),
        "comercio": str(gasto.get("comercio", "Unknown")).strip() or "Unknown",
        "categoria": str(gasto.get("categoria", "Otros")).strip() or "Otros",
        "fecha": str(gasto.get("fecha", "")).strip(),
    }
    url = f"{SUPABASE_URL}/rest/v1/gastos"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.post(url, json=payload, headers=_supabase_headers())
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


# ---------- Wallets (MongoDB-backed, no DDL required) ----------
# We store wallet definitions in MongoDB so the schema can evolve without
# requiring the user to run any SQL in Supabase. Each gasto in Supabase is
# associated to a wallet via a parallel MongoDB collection (`gasto_meta`)
# keyed by Supabase's integer primary key `id`. Legacy rows without meta
# automatically belong to the "Mi Cartera COP" default wallet — that
# back-fill happens on startup.

import uuid as _uuid

WALLET_PALETTE = [
    {"color": "#39FF14", "icon": "cash-outline"},
    {"color": "#8B5CF6", "icon": "wallet-outline"},
    {"color": "#F59E0B", "icon": "card-outline"},
    {"color": "#22D3EE", "icon": "globe-outline"},
    {"color": "#EC4899", "icon": "pricetag-outline"},
    {"color": "#34D399", "icon": "trending-up-outline"},
]


def _new_wallet_doc(name: str, currency: str, is_default: bool = False, idx: int = 0) -> dict:
    """Build a fresh wallet document. `idx` controls which palette colour is
    assigned so a brand-new app launch lights up with varied tones."""
    style = WALLET_PALETTE[idx % len(WALLET_PALETTE)]
    return {
        "_id": str(_uuid.uuid4()),
        "name": name,
        "currency": currency.upper(),
        "color": style["color"],
        "icon": style["icon"],
        "is_default": bool(is_default),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }


async def ensure_default_wallet() -> dict:
    """Create the bootstrap COP wallet on a fresh install. Idempotent."""
    existing = await db.wallets.find_one({"is_default": True})
    if existing:
        return existing
    # If there are non-default wallets but no flag yet, promote the first.
    any_w = await db.wallets.find_one({})
    if any_w:
        await db.wallets.update_one({"_id": any_w["_id"]}, {"$set": {"is_default": True}})
        any_w["is_default"] = True
        return any_w
    doc = _new_wallet_doc("Mi Cartera COP", "COP", is_default=True, idx=0)
    await db.wallets.insert_one(doc)
    logger.info("Bootstrapped default wallet id=%s currency=COP", doc["_id"])
    return doc


async def backfill_gasto_meta() -> int:
    """Assign every Supabase gasto that has no MongoDB meta entry to the
    default wallet so legacy data shows up in the new wallets UI."""
    default = await ensure_default_wallet()
    rows = await supabase_list_gastos()
    if not rows:
        return 0
    existing_ids = set()
    async for m in db.gasto_meta.find({}, {"_id": 1}):
        existing_ids.add(m["_id"])
    to_insert = []
    for r in rows:
        rid = r.get("id")
        if rid is None or rid in existing_ids:
            continue
        to_insert.append({
            "_id": rid,
            "wallet_id": default["_id"],
            "currency": default["currency"],
        })
    if to_insert:
        await db.gasto_meta.insert_many(to_insert)
        logger.info("Backfilled %d gasto_meta rows → wallet=%s", len(to_insert), default["_id"])
    return len(to_insert)


async def get_wallet_or_404(wallet_id: str) -> dict:
    w = await db.wallets.find_one({"_id": wallet_id})
    if not w:
        raise HTTPException(status_code=404, detail="Billetera no encontrada")
    return w


async def fetch_meta_map(gasto_ids: list) -> dict:
    """Return {supabase_id: {wallet_id, currency}} for the given ids."""
    out = {}
    if not gasto_ids:
        return out
    async for m in db.gasto_meta.find({"_id": {"$in": gasto_ids}}):
        out[m["_id"]] = {"wallet_id": m.get("wallet_id"), "currency": m.get("currency", "COP")}
    return out


async def attach_meta(rows: list) -> list:
    """Mutate the list of Supabase rows to inject wallet_id + currency."""
    default = await ensure_default_wallet()
    ids = [r.get("id") for r in rows if r.get("id") is not None]
    meta_map = await fetch_meta_map(ids)
    for r in rows:
        m = meta_map.get(r.get("id"))
        if m:
            r["wallet_id"] = m["wallet_id"]
            r["currency"] = m["currency"]
        else:
            # Legacy row that hasn't been backfilled yet.
            r["wallet_id"] = default["_id"]
            r["currency"] = default["currency"]
    return rows


async def insert_gasto_meta(supabase_id, wallet_id: str, currency: str) -> None:
    """Persist the wallet association immediately after a Supabase insert."""
    if supabase_id is None:
        logger.warning("insert_gasto_meta called without supabase_id — skipping")
        return
    doc = {
        "_id": supabase_id,
        "wallet_id": wallet_id,
        "currency": currency.upper(),
    }
    # Upsert so a retry doesn't break.
    await db.gasto_meta.update_one(
        {"_id": supabase_id},
        {"$set": doc},
        upsert=True,
    )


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

# ---------- Validation helpers ----------
# Union of every category string we know (across all 11 languages). Built
# once at import time so request-handlers can call `c in ALL_CATEGORIES`
# in O(1). Used by both manual + AI flows so we never persist a row with
# an exotic category that the dashboard donut can't render.
ALL_CATEGORIES: set[str] = {c for cats in CATEGORIES_BY_LANG.values() for c in cats}

# Upper guard for monto. Anything past 1 000 000 000 in any currency is
# almost certainly an LLM hallucination (5-digit dot vs comma confusion)
# or a fat-fingered manual entry. We reject these at the API boundary so
# they never land in Supabase and skew the global summary.
MAX_MONTO_VALUE: float = 1_000_000_000.0

# Acceptable date window for any persisted expense. Anything outside is
# rejected (manual flow) or clamped to "today" with date_found=False
# (AI flows) so we never persist 1899-12-30 or 3027-01-01 garbage.
MIN_FECHA: str = "2000-01-01"
# We allow up to +2 days into the future to give users in UTC-12 / UTC+14
# timezones some slack around midnight — beyond that something's wrong.
MAX_FECHA_OFFSET_DAYS: int = 2


def _is_valid_fecha(s: str) -> bool:
    """True iff `s` is YYYY-MM-DD, calendar-real, AND within
    [MIN_FECHA, today + MAX_FECHA_OFFSET_DAYS]. Defensive — used to
    reject impossible AI/user dates before they touch the database."""
    if not s or not isinstance(s, str):
        return False
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return False
    try:
        d = datetime.strptime(s, "%Y-%m-%d").date()
    except ValueError:
        # e.g. "2026-02-31" matches the regex but raises here.
        return False
    try:
        min_d = datetime.strptime(MIN_FECHA, "%Y-%m-%d").date()
    except ValueError:
        min_d = d
    today = datetime.now(timezone.utc).date()
    max_d = today.fromordinal(today.toordinal() + MAX_FECHA_OFFSET_DAYS)
    return min_d <= d <= max_d


def _normalize_category(c: str | None, lang: str | None = "es") -> str:
    """Map an arbitrary categoria string onto a canonical value.

    1. If it's already a known category (case-insensitive across all
       languages), return it as-is to preserve the original locale.
    2. Otherwise, return the user's language-appropriate "Others"
       fallback so the donut chart and category filters still work."""
    if c and isinstance(c, str):
        stripped = c.strip()
        if stripped in ALL_CATEGORIES:
            return stripped
        # Case-insensitive match (defensive — model occasionally
        # lowercases "comida").
        low = stripped.lower()
        for known in ALL_CATEGORIES:
            if known.lower() == low:
                return known
    lang_key = (lang or "es").lower()
    fallback_list = CATEGORIES_BY_LANG.get(lang_key, CATEGORIES_BY_LANG["es"])
    return fallback_list[-1]  # "Others" / "Otros" / …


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


NON_DECIMAL_CURRENCIES = {"COP", "JPY", "KRW", "CLP", "ISK", "VND", "PYG"}


def _normalize_monto(raw, currency_hint: Optional[str] = None) -> float:
    """Convert the LLM's "monto" into a sensible float, defensively.

    `currency_hint` (optional) is the ISO-4217 code the AI detected for
    this same extraction. When it identifies a currency that uses
    cents (USD, EUR, GBP, BRL, MXN, etc.) we DISABLE the "X.YYY →
    X*1000+YYY" thousands-artefact heuristic, because such currencies
    legitimately have prices like 88.030 / 88.03 which must NOT be
    multiplied by a thousand. We only apply the heuristic for
    non-decimal currencies (COP, JPY, KRW...) where the artefact is
    statistically the only explanation for a 3-decimal float.

    Common pitfall: in many LATAM/European receipts the integer amount
    uses "." as a thousand separator, so '44.995' (forty-four thousand
    nine hundred ninety-five pesos) gets emitted by the model as the
    float 44.995. We detect that pattern and rescue it.
    """
    ccy = (currency_hint or "").upper()
    apply_thousands_rescue = ccy == "" or ccy in NON_DECIMAL_CURRENCIES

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
    # separators on LATAM/European receipts — BUT ONLY for currencies
    # that don't have cents. For USD/EUR/etc. a value like 88.030
    # legitimately means 88.03 dollars/euros and the heuristic would
    # ruin the amount.
    if apply_thousands_rescue:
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

    # Extract currency hint FIRST so monto normalisation can use it to
    # decide whether the LATAM "X.YYY → X*1000+YYY" rescue is safe.
    raw_ccy = str(data.get("currency") or "").strip().upper()
    detected_ccy = raw_ccy if re.match(r"^[A-Z]{3}$", raw_ccy) else ""

    monto = _normalize_monto(data.get("monto", 0), currency_hint=detected_ccy)
    # P1 guard: an LLM hallucination ("monto": 9.9e15) would otherwise
    # poison the dashboard summary forever. Clamp to a sensible ceiling
    # and log the rescue so we can investigate later.
    if monto > MAX_MONTO_VALUE:
        logger.warning(
            "extract_receipt_data clamped monto %s → %s (ceiling)",
            monto, MAX_MONTO_VALUE,
        )
        monto = MAX_MONTO_VALUE
    if monto < 0:
        monto = 0.0

    comercio = str(data.get("comercio", "Unknown")).strip() or "Unknown"
    raw_cat = str(data.get("categoria", fallback_other)).strip() or fallback_other
    # Clamp the LLM-emitted category onto the canonical enum so an
    # exotic value ("Snacks") doesn't leak into the donut chart.
    categoria = _normalize_category(raw_cat, lang)
    # The model is now instructed to return the issuance date under the key
    # `fecha_emision_original`. We still accept legacy "fecha" responses for
    # backwards compatibility with older prompt versions.
    fecha = str(
        data.get("fecha_emision_original")
        or data.get("fecha")
        or ""
    ).strip()
    date_found = bool(data.get("date_found", True))
    # P1: full date sanity (regex + calendar + window). Anything outside
    # collapses to today, with date_found=False so the UI can flag it.
    if not _is_valid_fecha(fecha):
        if fecha:
            logger.warning(
                "extract_receipt_data rejected fecha=%r — falling back to today",
                fecha,
            )
        fecha = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        date_found = False

    return {
        "monto": monto,
        "comercio": comercio,
        "categoria": categoria,
        "fecha": fecha,
        "date_found": date_found,
        "detected_currency": detected_ccy,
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
    # Auto-route to the wallet matching the AI-detected currency. The
    # client may still pin a specific wallet_id explicitly (e.g. when the
    # user picks one from the in-app selector); that always wins.
    wallet, ccy = await _route_extracted_to_wallet(
        extracted,
        req_wallet_id=req.wallet_id,
        req_currency=req.currency,
    )
    saved = await supabase_insert_gasto(extracted)
    await insert_gasto_meta(saved.get("id"), wallet["_id"], ccy)
    saved["wallet_id"] = wallet["_id"]
    saved["currency"] = ccy
    # Surface the AI's metadata so the mobile UI can show "Date read from
    # receipt? ✓" / "Currency detected: USD" badges if it wants.
    return {
        "extracted": extracted,
        "saved": saved,
        "wallet_id": wallet["_id"],
        "currency": ccy,
        "wallet_name": wallet.get("name"),
        "date_found": extracted.get("date_found", True),
        "detected_currency": extracted.get("detected_currency", ""),
    }


@api_router.get("/gastos")
async def list_gastos(wallet_id: Optional[str] = None):
    rows = await supabase_list_gastos()
    rows = await attach_meta(rows)
    if wallet_id:
        rows = [r for r in rows if r.get("wallet_id") == wallet_id]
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
        # Clean up the wallet metadata too — otherwise the orphan
        # meta would skew per-wallet spent totals on the next fetch.
        await db.gasto_meta.delete_one({"_id": payload.id})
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
        # P1: enforce non-negative + bounded upper limit so a hallucinated
        # AI value or a copy-paste mistake can't dump a 1e15 row into the
        # ledger (which then poisons every summary that follows).
        m = float(payload.monto)
        if m < 0:
            raise HTTPException(status_code=400, detail="monto debe ser >= 0")
        if m > MAX_MONTO_VALUE:
            raise HTTPException(
                status_code=400,
                detail=f"monto excede el máximo permitido ({MAX_MONTO_VALUE:.0f})",
            )
        patch["monto"] = m
    if payload.comercio is not None:
        patch["comercio"] = str(payload.comercio).strip()
    if payload.categoria is not None:
        # P1: clamp categoria to the canonical enum. If the client posts
        # a garbage string ("foo") we fall back to the user's "Others"
        # value rather than rejecting the whole PATCH — keeps the edit
        # screen forgiving while still preventing freeform categories
        # from leaking into the database.
        patch["categoria"] = _normalize_category(payload.categoria, "es")
    if payload.fecha is not None:
        if not _is_valid_fecha(payload.fecha):
            raise HTTPException(
                status_code=400,
                detail="fecha inválida: debe ser YYYY-MM-DD y estar dentro de un rango razonable",
            )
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
    if payload.monthly_budget > MAX_MONTO_VALUE:
        raise HTTPException(
            status_code=400,
            detail=f"El presupuesto excede el máximo permitido ({MAX_MONTO_VALUE:.0f})",
        )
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

    raw_ccy = str(data.get("currency") or "").strip().upper()
    detected_ccy = raw_ccy if re.match(r"^[A-Z]{3}$", raw_ccy) else ""
    monto = _normalize_monto(data.get("monto", 0), currency_hint=detected_ccy)
    # P1 guard: clamp absurd amounts coming out of the voice/SMS LLM.
    if monto > MAX_MONTO_VALUE:
        logger.warning(
            "extract_from_text(%s) clamped monto %s → %s (ceiling)",
            mode, monto, MAX_MONTO_VALUE,
        )
        monto = MAX_MONTO_VALUE
    if monto < 0:
        monto = 0.0
    cats = CATEGORIES_BY_LANG.get(lang.lower() if lang else "es", CATEGORIES_BY_LANG["es"])
    fallback_other = cats[-1]
    comercio = str(data.get("comercio", "Unknown")).strip() or "Unknown"
    raw_cat = str(data.get("categoria", fallback_other)).strip() or fallback_other
    categoria = _normalize_category(raw_cat, lang)
    fecha = str(data.get("fecha") or "").strip()
    date_found = _is_valid_fecha(fecha)
    if not date_found:
        if fecha:
            logger.warning(
                "extract_from_text(%s) rejected fecha=%r — falling back to today",
                mode, fecha,
            )
        fecha = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return {
        "monto": monto,
        "comercio": comercio,
        "categoria": categoria,
        "fecha": fecha,
        "date_found": date_found,
        "detected_currency": detected_ccy,
    }


@api_router.post("/process-text")
async def process_text(req: ProcessTextRequest):
    extracted = await extract_from_text(req.text, lang=req.lang or "es", mode="text")
    wallet, ccy = await _route_extracted_to_wallet(
        extracted,
        req_wallet_id=req.wallet_id,
        req_currency=req.currency,
    )
    saved = await supabase_insert_gasto(extracted)
    await insert_gasto_meta(saved.get("id"), wallet["_id"], ccy)
    saved["wallet_id"] = wallet["_id"]
    saved["currency"] = ccy
    return {
        "extracted": extracted,
        "saved": saved,
        "wallet_id": wallet["_id"],
        "currency": ccy,
        "wallet_name": wallet.get("name"),
        "date_found": extracted.get("date_found", True),
        "detected_currency": extracted.get("detected_currency", ""),
    }


@api_router.post("/parse-sms")
async def parse_sms(req: ParseSmsRequest):
    extracted = await extract_from_text(req.sms_text, lang=req.lang or "es", mode="sms")
    wallet, ccy = await _route_extracted_to_wallet(
        extracted,
        req_wallet_id=req.wallet_id,
        req_currency=req.currency,
    )
    saved = await supabase_insert_gasto(extracted)
    await insert_gasto_meta(saved.get("id"), wallet["_id"], ccy)
    saved["wallet_id"] = wallet["_id"]
    saved["currency"] = ccy
    return {
        "extracted": extracted,
        "saved": saved,
        "wallet_id": wallet["_id"],
        "currency": ccy,
        "wallet_name": wallet.get("name"),
        "date_found": extracted.get("date_found", True),
        "detected_currency": extracted.get("detected_currency", ""),
    }


# ---------- Wallet helpers + REST ----------
async def _resolve_wallet(wallet_id: Optional[str]) -> dict:
    """Resolve a wallet by id, falling back to the user's default. We always
    return SOME wallet so legacy callers that don't yet pass wallet_id keep
    working."""
    if wallet_id:
        w = await db.wallets.find_one({"_id": wallet_id})
        if w:
            return w
        logger.warning("Unknown wallet_id=%s — falling back to default", wallet_id)
    return await ensure_default_wallet()


async def ensure_wallet_for_currency(currency: str, name_hint: Optional[str] = None) -> dict:
    """Find — or transparently CREATE — the wallet that holds a given
    currency. This is the heart of "automatic routing by currency": when
    the AI extracts USD from a receipt, the user shouldn't have to
    manually create a wallet first; the app does it for them.

    `name_hint` is used only when the wallet has to be created. Defaults
    to `Mi Cartera <CCY>` (matches the auto-create convention the
    frontend uses when the user switches region)."""
    ccy = (currency or "").upper().strip()
    if not ccy or not re.match(r"^[A-Z]{3}$", ccy):
        # Nothing detected → fall back to the user's default wallet.
        return await ensure_default_wallet()
    existing = await db.wallets.find_one({"currency": ccy})
    if existing:
        return existing
    # No wallet for this currency yet → create one. We do NOT make it
    # default because the user's existing default should stay sticky.
    total = await db.wallets.count_documents({})
    name = (name_hint or f"Mi Cartera {ccy}").strip()
    doc = _new_wallet_doc(name, ccy, is_default=False, idx=total)
    await db.wallets.insert_one(doc)
    logger.info(
        "Auto-created wallet for currency=%s id=%s (triggered by AI extraction)",
        ccy, doc["_id"],
    )
    return doc


async def _route_extracted_to_wallet(
    extracted: dict,
    req_wallet_id: Optional[str],
    req_currency: Optional[str],
) -> tuple[dict, str]:
    """Decide which wallet a fresh extraction belongs to.

    Priority order:
      1. Explicit wallet_id from the request (UI long-press / picker).
      2. AI-detected currency from the receipt / text / SMS itself.
      3. Currency hint passed by the client (active region's currency).
      4. The user's default wallet.

    Always returns (wallet_doc, currency_iso_uppercase).
    """
    # 1) Honour an explicit wallet id when present and valid.
    if req_wallet_id:
        w = await db.wallets.find_one({"_id": req_wallet_id})
        if w:
            ccy = (req_currency or w.get("currency") or "COP").upper()
            return w, ccy
        logger.warning("Ignoring unknown wallet_id=%s, falling back to AI/region", req_wallet_id)

    # 2) AI-detected currency from the extraction (preferred).
    ai_ccy = str(extracted.get("detected_currency") or "").upper().strip()
    if re.match(r"^[A-Z]{3}$", ai_ccy):
        w = await ensure_wallet_for_currency(ai_ccy)
        return w, ai_ccy

    # 3) Region currency hint sent by the client.
    region_ccy = (req_currency or "").upper().strip()
    if re.match(r"^[A-Z]{3}$", region_ccy):
        w = await ensure_wallet_for_currency(region_ccy)
        return w, region_ccy

    # 4) Last resort — default wallet.
    w = await ensure_default_wallet()
    return w, w.get("currency", "COP").upper()


def _wallet_to_response(w: dict) -> dict:
    return {
        "id": w["_id"],
        "name": w.get("name", ""),
        "currency": w.get("currency", "COP"),
        "color": w.get("color", "#8B5CF6"),
        "icon": w.get("icon", "wallet-outline"),
        "is_default": bool(w.get("is_default", False)),
        "created_at": w.get("created_at"),
    }


@api_router.get("/wallets")
async def list_wallets():
    """Return every wallet PLUS the live per-wallet spent total computed
    from the linked Supabase rows. The frontend uses this single payload
    to paint the wallet carousel and the consolidated badge."""
    cursor = db.wallets.find({}).sort("created_at", 1)
    wallets = [w async for w in cursor]
    if not wallets:
        # First-ever call from a clean install: bootstrap so the UI has
        # something to render right away.
        await ensure_default_wallet()
        cursor = db.wallets.find({}).sort("created_at", 1)
        wallets = [w async for w in cursor]
    rows = await supabase_list_gastos()
    rows = await attach_meta(rows)
    spent_by_wallet: dict = {}
    count_by_wallet: dict = {}
    month_prefix = datetime.now(timezone.utc).strftime("%Y-%m")
    for r in rows:
        wid = r.get("wallet_id")
        try:
            amt = float(r.get("monto", 0) or 0)
        except Exception:
            amt = 0.0
        if str(r.get("fecha", "")).startswith(month_prefix):
            spent_by_wallet[wid] = spent_by_wallet.get(wid, 0.0) + amt
        count_by_wallet[wid] = count_by_wallet.get(wid, 0) + 1
    out = []
    for w in wallets:
        resp = _wallet_to_response(w)
        resp["spent_month"] = round(spent_by_wallet.get(w["_id"], 0.0), 2)
        resp["transactions"] = int(count_by_wallet.get(w["_id"], 0))
        out.append(resp)
    return {"wallets": out}


@api_router.post("/wallets")
async def create_wallet(payload: WalletCreate):
    name = (payload.name or "").strip()
    currency = (payload.currency or "").upper().strip()
    if not name:
        raise HTTPException(status_code=400, detail="name requerido")
    if not currency or len(currency) > 5:
        raise HTTPException(status_code=400, detail="currency inválida (ISO-4217)")
    # Reject duplicate currency to keep the model clean: one wallet per
    # currency is the whole point of "no mezclar divisas".
    existing = await db.wallets.find_one({"currency": currency})
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Ya existe una billetera para la moneda {currency}",
        )
    total = await db.wallets.count_documents({})
    doc = _new_wallet_doc(name, currency, is_default=bool(payload.is_default), idx=total)
    if payload.is_default:
        # Only ONE wallet may be default at a time.
        await db.wallets.update_many({}, {"$set": {"is_default": False}})
    elif total == 0:
        # First wallet ever — force it to be the default.
        doc["is_default"] = True
    await db.wallets.insert_one(doc)
    return {"wallet": _wallet_to_response(doc)}


@api_router.patch("/wallets/{wallet_id}")
async def update_wallet(wallet_id: str, payload: WalletUpdate):
    w = await get_wallet_or_404(wallet_id)
    patch = {}
    if payload.name is not None:
        nm = payload.name.strip()
        if not nm:
            raise HTTPException(status_code=400, detail="name no puede ser vacío")
        patch["name"] = nm
    if payload.color is not None:
        patch["color"] = payload.color
    if payload.icon is not None:
        patch["icon"] = payload.icon
    if payload.is_default is True:
        await db.wallets.update_many({}, {"$set": {"is_default": False}})
        patch["is_default"] = True
    if not patch:
        raise HTTPException(status_code=400, detail="Nada que actualizar")
    await db.wallets.update_one({"_id": wallet_id}, {"$set": patch})
    w = await db.wallets.find_one({"_id": wallet_id})
    return {"wallet": _wallet_to_response(w)}


@api_router.delete("/wallets/{wallet_id}")
async def delete_wallet(wallet_id: str):
    w = await get_wallet_or_404(wallet_id)
    if w.get("is_default"):
        raise HTTPException(status_code=400, detail="No puedes eliminar la billetera por defecto")
    # Refuse to delete a wallet that still has gastos linked — the user
    # must reassign them first, otherwise we'd orphan the data.
    linked = await db.gasto_meta.count_documents({"wallet_id": wallet_id})
    if linked > 0:
        raise HTTPException(
            status_code=409,
            detail=f"La billetera tiene {linked} gastos asociados. Reasígnalos o elimínalos primero.",
        )
    await db.wallets.delete_one({"_id": wallet_id})
    return {"deleted": 1}


@api_router.post("/gastos")
async def create_manual_gasto(payload: ManualGastoCreate):
    """Manual expense creation path (no AI). Used by the Add screen."""
    if payload.monto < 0:
        raise HTTPException(status_code=400, detail="monto debe ser >= 0")
    if payload.monto > MAX_MONTO_VALUE:
        raise HTTPException(
            status_code=400,
            detail=f"monto excede el máximo permitido ({MAX_MONTO_VALUE:.0f})",
        )
    if not _is_valid_fecha(payload.fecha):
        raise HTTPException(
            status_code=400,
            detail="fecha inválida: debe ser YYYY-MM-DD y estar dentro de un rango razonable",
        )
    # Clamp categoria onto the canonical enum (per-language). A typo
    # like "comidas" becomes the user's "Others" instead of crashing the
    # donut chart later on.
    categoria = _normalize_category(payload.categoria, "es")
    wallet = await _resolve_wallet(payload.wallet_id)
    ccy = (payload.currency or wallet["currency"]).upper()
    row = {
        "monto": float(payload.monto),
        "comercio": payload.comercio.strip() or "Unknown",
        "categoria": categoria,
        "fecha": payload.fecha,
    }
    saved = await supabase_insert_gasto(row)
    await insert_gasto_meta(saved.get("id"), wallet["_id"], ccy)
    saved["wallet_id"] = wallet["_id"]
    saved["currency"] = ccy
    return {"saved": saved}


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


@app.on_event("startup")
async def startup_bootstrap():
    """Initialise the wallets collection and back-fill any existing Supabase
    gasto rows with a wallet_id pointing to the default 'Mi Cartera COP'.
    Idempotent — safe to run on every cold start."""
    try:
        await ensure_default_wallet()
        n = await backfill_gasto_meta()
        if n:
            logger.info("Startup: backfilled %d legacy gastos → default wallet", n)
        else:
            logger.info("Startup: wallets bootstrap OK, no backfill needed")
    except Exception as e:
        # Never block boot if Supabase is unreachable — the rest of the
        # API will still respond to other calls. We'll retry on demand.
        logger.warning("Startup bootstrap skipped: %s", e)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
