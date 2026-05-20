"""Wallet bootstrap & helpers.

We store wallet definitions in MongoDB so the schema can evolve without
requiring the user to run any SQL in Supabase. Each gasto in Supabase
is linked to a wallet via a parallel MongoDB collection (`gasto_meta`)
keyed by Supabase's integer primary key.
"""
import re
import uuid as _uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException

from core.config import logger
from core.db import db
from core.supabase import list_gastos as supabase_list_gastos

# Palette of colour + icon presets used when a new wallet is created.
# Index rotates through these so a fresh app launch has visual variety.
WALLET_PALETTE = [
    {"color": "#39FF14", "icon": "cash-outline"},
    {"color": "#8B5CF6", "icon": "wallet-outline"},
    {"color": "#F59E0B", "icon": "card-outline"},
    {"color": "#22D3EE", "icon": "globe-outline"},
    {"color": "#EC4899", "icon": "pricetag-outline"},
    {"color": "#34D399", "icon": "trending-up-outline"},
]


def new_wallet_doc(name: str, currency: str, is_default: bool = False, idx: int = 0) -> dict:
    """Build a fresh wallet document."""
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
    any_w = await db.wallets.find_one({})
    if any_w:
        await db.wallets.update_one({"_id": any_w["_id"]}, {"$set": {"is_default": True}})
        any_w["is_default"] = True
        return any_w
    doc = new_wallet_doc("Mi Cartera COP", "COP", is_default=True, idx=0)
    await db.wallets.insert_one(doc)
    logger.info("Bootstrapped default wallet id=%s currency=COP", doc["_id"])
    return doc


async def backfill_gasto_meta() -> int:
    """Assign every Supabase gasto without a meta entry to the default wallet."""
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
    await db.gasto_meta.update_one(
        {"_id": supabase_id},
        {"$set": doc},
        upsert=True,
    )


async def resolve_wallet(wallet_id: Optional[str]) -> dict:
    """Resolve a wallet by id, falling back to the user's default."""
    if wallet_id:
        w = await db.wallets.find_one({"_id": wallet_id})
        if w:
            return w
        logger.warning("Unknown wallet_id=%s — falling back to default", wallet_id)
    return await ensure_default_wallet()


async def ensure_wallet_for_currency(currency: str, name_hint: Optional[str] = None) -> dict:
    """Find — or transparently CREATE — the wallet for a given currency."""
    ccy = (currency or "").upper().strip()
    if not ccy or not re.match(r"^[A-Z]{3}$", ccy):
        return await ensure_default_wallet()
    existing = await db.wallets.find_one({"currency": ccy})
    if existing:
        return existing
    total = await db.wallets.count_documents({})
    name = (name_hint or f"Mi Cartera {ccy}").strip()
    doc = new_wallet_doc(name, ccy, is_default=False, idx=total)
    await db.wallets.insert_one(doc)
    logger.info(
        "Auto-created wallet for currency=%s id=%s (triggered by AI extraction)",
        ccy, doc["_id"],
    )
    return doc


async def route_extracted_to_wallet(
    extracted: dict,
    req_wallet_id: Optional[str],
    req_currency: Optional[str],
) -> tuple[dict, str]:
    """Decide which wallet a fresh extraction belongs to.

    Priority order:
      1. Explicit wallet_id from the request.
      2. AI-detected currency from the receipt / text / SMS.
      3. Currency hint passed by the client.
      4. The user's default wallet.
    """
    if req_wallet_id:
        w = await db.wallets.find_one({"_id": req_wallet_id})
        if w:
            ccy = (req_currency or w.get("currency") or "COP").upper()
            return w, ccy
        logger.warning("Ignoring unknown wallet_id=%s, falling back to AI/region", req_wallet_id)

    ai_ccy = str(extracted.get("detected_currency") or "").upper().strip()
    if re.match(r"^[A-Z]{3}$", ai_ccy):
        w = await ensure_wallet_for_currency(ai_ccy)
        return w, ai_ccy

    region_ccy = (req_currency or "").upper().strip()
    if re.match(r"^[A-Z]{3}$", region_ccy):
        w = await ensure_wallet_for_currency(region_ccy)
        return w, region_ccy

    w = await ensure_default_wallet()
    return w, w.get("currency", "COP").upper()


def wallet_to_response(w: dict) -> dict:
    return {
        "id": w["_id"],
        "name": w.get("name", ""),
        "currency": w.get("currency", "COP"),
        "color": w.get("color", "#8B5CF6"),
        "icon": w.get("icon", "wallet-outline"),
        "is_default": bool(w.get("is_default", False)),
        "created_at": w.get("created_at"),
    }
