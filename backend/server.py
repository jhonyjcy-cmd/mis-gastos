from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import json
import logging
import re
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
        f"You extract structured data from expense screenshots and receipts. "
        f"Reply EXCLUSIVELY with a valid JSON object, no extra text, no markdown.\n\n"
        f"Required fields:\n"
        f"- monto: number (float) — the total amount, no currency symbols.\n"
        f"- comercio: string — the merchant/vendor name. Translate descriptive names "
        f"(e.g., 'Coffee Shop' → its translation) into {lang_name}, but KEEP brand names "
        f"and proper nouns AS IS (e.g., 'Starbucks', 'Amazon', 'Uber').\n"
        f"- categoria: string — MUST be one of: {cats_list}.\n"
        f"- fecha: string — MUST be in strict YYYY-MM-DD format.\n"
        f"  STEP 1: Carefully scan the ENTIRE receipt/screenshot text for ANY visible date. "
        f"Look for labels like 'Date', 'Fecha', 'Issued', 'Emitido', 'Invoice date', 'Trans. date', "
        f"'Posted', 'Día', 'Fecha de factura', timestamps, or date stamps anywhere in the image.\n"
        f"  STEP 2: Common date formats you MUST recognise and convert to YYYY-MM-DD:\n"
        f"      • DD/MM/YYYY  → e.g. '18/05/2026' → '2026-05-18'\n"
        f"      • MM/DD/YYYY  → e.g. '05/18/2026' → '2026-05-18'\n"
        f"      • DD-MM-YYYY, DD.MM.YYYY, YYYY/MM/DD, YYYY.MM.DD\n"
        f"      • '18 de mayo de 2026', 'May 18, 2026', '18 May 2026', '18-May-2026'\n"
        f"      • Two-digit years like '18/05/26' → assume 20YY (e.g. '2026-05-18').\n"
        f"  STEP 3: If you genuinely cannot find ANY date on the receipt (after scanning the "
        f"whole image), and ONLY in that case, return today's date: \"{today}\".\n"
        f"  Never invent a date and never use today as a default when a real date is visible.\n\n"
        f"All textual values must be written in {lang_name}.\n"
        f"Example: {{\"monto\": 25.50, \"comercio\": \"Starbucks\", "
        f"\"categoria\": \"{cats[0]}\", \"fecha\": \"2026-03-12\"}}"
    )


# ---------- OpenAI Vision (gpt-4o-mini) extraction ----------
VISION_SYSTEM_PROMPT = (
    "Eres un asistente que extrae información estructurada de recibos, facturas y capturas de pantalla de "
    "transacciones (transferencias, pagos con tarjeta, etc.). Responde EXCLUSIVAMENTE con un objeto JSON válido, "
    "sin texto adicional, sin markdown, sin comentarios.\n\n"
    "Campos requeridos:\n"
    "- monto: número (float) en la moneda del recibo (sin símbolos, solo el valor numérico). Si hay total, usa el total.\n"
    "- comercio: string con el nombre del comercio/empresa/persona destinataria del pago.\n"
    "- categoria: string. Elige una de: \"Comida\", \"Transporte\", \"Compras\", \"Entretenimiento\", "
    "\"Servicios\", \"Salud\", \"Educacion\", \"Hogar\", \"Viajes\", \"Otros\".\n"
    "- fecha: string en formato YYYY-MM-DD. Si no hay fecha visible, usa la fecha de hoy.\n\n"
    "Ejemplo de respuesta: {\"monto\": 25.50, \"comercio\": \"Starbucks\", \"categoria\": \"Comida\", \"fecha\": \"2025-03-12\"}"
)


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


async def extract_receipt_data(image_base64: str, lang: str = "es") -> dict:
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="EMERGENT_LLM_KEY no configurado")

    system_prompt = build_system_prompt(lang)
    cats = CATEGORIES_BY_LANG.get(lang.lower() if lang else "es", CATEGORIES_BY_LANG["es"])
    fallback_other = cats[-1]

    session_id = f"receipt-{datetime.now(timezone.utc).timestamp()}"
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=session_id,
        system_message=system_prompt,
    ).with_model("openai", "gpt-4o-mini")

    image = ImageContent(image_base64=image_base64)
    msg = UserMessage(
        text=(
            "Analyze this receipt/screenshot and extract the expense data as JSON "
            "with fields: monto, comercio, categoria, fecha. "
            "VERY IMPORTANT: find the REAL invoice/transaction date written on the "
            "image and convert it to YYYY-MM-DD. Only fall back to today if no date "
            "is visible anywhere."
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

    try:
        monto = float(str(data.get("monto", 0)).replace(",", "."))
    except Exception:
        monto = 0.0

    comercio = str(data.get("comercio", "Unknown")).strip() or "Unknown"
    categoria = str(data.get("categoria", fallback_other)).strip() or fallback_other
    fecha = str(data.get("fecha", "")).strip()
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
    created_at: str


class UpdateGastoRequest(BaseModel):
    created_at: str
    monto: Optional[float] = None
    comercio: Optional[str] = None
    categoria: Optional[str] = None
    fecha: Optional[str] = None


@api_router.post("/gastos/delete")
async def delete_gasto(payload: DeleteGastoRequest):
    if not payload.created_at:
        raise HTTPException(status_code=400, detail="created_at requerido")
    deleted = await supabase_delete_gasto(payload.created_at)
    return {"deleted": deleted}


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
