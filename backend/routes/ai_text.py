"""Free-text + SMS expense extraction endpoints.

- `POST /api/process-text` — user-dictated notes / voice transcription.
- `POST /api/parse-sms`    — bank notification simulator.

Both share `extract_from_text` and apply the same wallet routing.
"""
from fastapi import APIRouter

from core.llm_extract import extract_from_text
from core.supabase import insert_gasto
from core.wallets import insert_gasto_meta, route_extracted_to_wallet
from models import ParseSmsRequest, ProcessTextRequest

router = APIRouter()


async def _save_and_route(extracted: dict, req_wallet_id, req_currency):
    """Shared write path used by /process-text and /parse-sms."""
    wallet, ccy = await route_extracted_to_wallet(
        extracted,
        req_wallet_id=req_wallet_id,
        req_currency=req_currency,
    )
    saved = await insert_gasto(extracted)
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


@router.post("/process-text")
async def process_text(req: ProcessTextRequest):
    extracted = await extract_from_text(req.text, lang=req.lang or "es", mode="text")
    return await _save_and_route(extracted, req.wallet_id, req.currency)


@router.post("/parse-sms")
async def parse_sms(req: ParseSmsRequest):
    extracted = await extract_from_text(req.sms_text, lang=req.lang or "es", mode="sms")
    return await _save_and_route(extracted, req.wallet_id, req.currency)
