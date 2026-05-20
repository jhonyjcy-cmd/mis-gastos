"""OCR receipt extraction endpoint (`POST /api/process-receipt`).

Accepts a base64 image, sends it through OpenAI Vision via the
shared `extract_receipt_data` helper, then routes the result to
the correct wallet using `route_extracted_to_wallet` (AI-detected
currency → region hint → default).
"""
from fastapi import APIRouter, HTTPException

from core.llm_extract import extract_receipt_data
from core.supabase import insert_gasto
from core.wallets import insert_gasto_meta, route_extracted_to_wallet
from models import ProcessReceiptRequest

router = APIRouter()


@router.post("/process-receipt")
async def process_receipt(req: ProcessReceiptRequest):
    if not req.image_base64:
        raise HTTPException(status_code=400, detail="image_base64 requerido")
    b64 = req.image_base64
    if b64.startswith("data:"):
        b64 = b64.split(",", 1)[-1]

    extracted = await extract_receipt_data(b64, lang=req.lang or "es")
    wallet, ccy = await route_extracted_to_wallet(
        extracted,
        req_wallet_id=req.wallet_id,
        req_currency=req.currency,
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
