"""LLM extraction round-trips.

Wraps `emergentintegrations.LlmChat` for the two main paths:
- `extract_receipt_data` — OCR over a base64 image.
- `extract_from_text`    — free-text and SMS parsing.

Both helpers run the LLM, parse JSON, validate / clamp every field,
and return a dict ready to be inserted into Supabase.
"""
import hashlib
import re
from datetime import datetime, timezone

from emergentintegrations.llm.chat import ImageContent, LlmChat, UserMessage
from fastapi import HTTPException

from core.config import EMERGENT_LLM_KEY, MAX_MONTO_VALUE, logger
from core.i18n import CATEGORIES_BY_LANG
from core.images import ensure_jpeg_base64
from core.llm_prompts import build_system_prompt, build_text_extraction_prompt
from core.validation import (
    is_valid_fecha,
    normalize_category,
    normalize_monto,
    parse_json_from_llm,
)


async def extract_receipt_data(image_base64: str, lang: str = "es") -> dict:
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="EMERGENT_LLM_KEY no configurado")

    system_prompt = build_system_prompt(lang)
    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    prompt_hash = hashlib.sha1(system_prompt.encode("utf-8")).hexdigest()[:10]
    logger.info(
        "extract_receipt_data lang=%s today=%s prompt_len=%d prompt_sha=%s",
        lang, today_iso, len(system_prompt), prompt_hash,
    )

    session_id = f"receipt-v2-{datetime.now(timezone.utc).timestamp()}"
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=session_id,
        system_message=system_prompt,
    ).with_model("openai", "gpt-4o-mini")

    image_base64 = ensure_jpeg_base64(image_base64)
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
        logger.error(f"LLM call failed (lang={lang}): {e}")
        raise HTTPException(
            status_code=502,
            detail="LLM rejected the image. Please retry with a clearer receipt photo.",
        )
    logger.info(f"LLM raw response (lang={lang}): {raw}")

    try:
        data = parse_json_from_llm(str(raw))
    except Exception as e:
        logger.error(f"Failed to parse LLM JSON: {e} | raw={raw}")
        raise HTTPException(status_code=422, detail="No se pudo interpretar la respuesta de la IA")

    raw_ccy = str(data.get("currency") or "").strip().upper()
    detected_ccy = raw_ccy if re.match(r"^[A-Z]{3}$", raw_ccy) else ""

    monto = normalize_monto(data.get("monto", 0), currency_hint=detected_ccy)
    if monto > MAX_MONTO_VALUE:
        logger.warning(
            "extract_receipt_data clamped monto %s → %s (ceiling)",
            monto, MAX_MONTO_VALUE,
        )
        monto = MAX_MONTO_VALUE
    if monto < 0:
        monto = 0.0

    cats = CATEGORIES_BY_LANG.get(lang.lower() if lang else "es", CATEGORIES_BY_LANG["es"])
    fallback_other = cats[-1]
    comercio = str(data.get("comercio", "Unknown")).strip() or "Unknown"
    raw_cat = str(data.get("categoria", fallback_other)).strip() or fallback_other
    categoria = normalize_category(raw_cat, lang)

    fecha = str(
        data.get("fecha_emision_original")
        or data.get("fecha")
        or ""
    ).strip()
    date_found = bool(data.get("date_found", True))
    if not is_valid_fecha(fecha):
        if fecha:
            logger.warning(
                "extract_receipt_data rejected fecha=%r — falling back to today",
                fecha,
            )
        fecha = today_iso
        date_found = False

    return {
        "monto": monto,
        "comercio": comercio,
        "categoria": categoria,
        "fecha": fecha,
        "date_found": date_found,
        "detected_currency": detected_ccy,
    }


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
        data = parse_json_from_llm(str(raw))
    except Exception as e:
        logger.error(f"Failed to parse LLM JSON ({mode}): {e} | raw={raw}")
        raise HTTPException(status_code=422, detail="No se pudo interpretar la respuesta de la IA")

    raw_ccy = str(data.get("currency") or "").strip().upper()
    detected_ccy = raw_ccy if re.match(r"^[A-Z]{3}$", raw_ccy) else ""
    monto = normalize_monto(data.get("monto", 0), currency_hint=detected_ccy)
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
    categoria = normalize_category(raw_cat, lang)
    fecha = str(data.get("fecha") or "").strip()
    date_found = is_valid_fecha(fecha)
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
