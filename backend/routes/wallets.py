"""Wallet CRUD endpoints.

Wallet definitions live in MongoDB — no Supabase DDL required. The
linked gastos are correlated via the `gasto_meta` collection (see
`core.wallets`).
"""
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException

from core.db import db
from core.supabase import list_gastos
from core.wallets import (
    attach_meta,
    ensure_default_wallet,
    get_wallet_or_404,
    new_wallet_doc,
    wallet_to_response,
)
from models import WalletCreate, WalletUpdate

router = APIRouter()


@router.get("/wallets")
async def list_wallets():
    """Return every wallet PLUS the live per-wallet spent total for the
    current calendar month."""
    cursor = db.wallets.find({}).sort("created_at", 1)
    wallets = [w async for w in cursor]
    if not wallets:
        # First-ever call from a clean install: bootstrap so the UI
        # has something to render right away.
        await ensure_default_wallet()
        cursor = db.wallets.find({}).sort("created_at", 1)
        wallets = [w async for w in cursor]
    rows = await list_gastos()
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
        resp = wallet_to_response(w)
        resp["spent_month"] = round(spent_by_wallet.get(w["_id"], 0.0), 2)
        resp["transactions"] = int(count_by_wallet.get(w["_id"], 0))
        out.append(resp)
    return {"wallets": out}


@router.post("/wallets")
async def create_wallet(payload: WalletCreate):
    name = (payload.name or "").strip()
    currency = (payload.currency or "").upper().strip()
    if not name:
        raise HTTPException(status_code=400, detail="name requerido")
    if not currency or len(currency) > 5:
        raise HTTPException(status_code=400, detail="currency inválida (ISO-4217)")
    existing = await db.wallets.find_one({"currency": currency})
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Ya existe una billetera para la moneda {currency}",
        )
    total = await db.wallets.count_documents({})
    doc = new_wallet_doc(name, currency, is_default=bool(payload.is_default), idx=total)
    if payload.is_default:
        # Only ONE wallet may be default at a time.
        await db.wallets.update_many({}, {"$set": {"is_default": False}})
    elif total == 0:
        doc["is_default"] = True
    await db.wallets.insert_one(doc)
    return {"wallet": wallet_to_response(doc)}


@router.patch("/wallets/{wallet_id}")
async def update_wallet(wallet_id: str, payload: WalletUpdate):
    await get_wallet_or_404(wallet_id)
    patch: dict = {}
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
    return {"wallet": wallet_to_response(w)}


@router.delete("/wallets/{wallet_id}")
async def delete_wallet(wallet_id: str):
    w = await get_wallet_or_404(wallet_id)
    if w.get("is_default"):
        raise HTTPException(status_code=400, detail="No puedes eliminar la billetera por defecto")
    linked = await db.gasto_meta.count_documents({"wallet_id": wallet_id})
    if linked > 0:
        raise HTTPException(
            status_code=409,
            detail=f"La billetera tiene {linked} gastos asociados. Reasígnalos o elimínalos primero.",
        )
    await db.wallets.delete_one({"_id": wallet_id})
    return {"deleted": 1}
