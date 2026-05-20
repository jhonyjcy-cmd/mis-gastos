"""`gastos` resource — list, manual create, update, delete.

All write paths go through the strict validators in
`core.validation` so impossible dates / categories / amounts can
never land in Supabase.
"""
from typing import Optional

from fastapi import APIRouter, HTTPException

from core.config import MAX_MONTO_VALUE
from core.db import db
from core.supabase import (
    delete_gasto_by_created_at,
    delete_gasto_by_id,
    insert_gasto,
    list_gastos,
    update_gasto as supabase_update_gasto,
)
from core.validation import is_valid_fecha, normalize_category
from core.wallets import (
    attach_meta,
    insert_gasto_meta,
    resolve_wallet,
)
from models import (
    DeleteGastoRequest,
    ManualGastoCreate,
    UpdateGastoRequest,
)

router = APIRouter()


@router.get("/gastos")
async def get_gastos(wallet_id: Optional[str] = None):
    rows = await list_gastos()
    rows = await attach_meta(rows)
    if wallet_id:
        rows = [r for r in rows if r.get("wallet_id") == wallet_id]
    return {"gastos": rows}


@router.post("/gastos")
async def create_manual_gasto(payload: ManualGastoCreate):
    """Manual expense creation path (no AI)."""
    if payload.monto < 0:
        raise HTTPException(status_code=400, detail="monto debe ser >= 0")
    if payload.monto > MAX_MONTO_VALUE:
        raise HTTPException(
            status_code=400,
            detail=f"monto excede el máximo permitido ({MAX_MONTO_VALUE:.0f})",
        )
    if not is_valid_fecha(payload.fecha):
        raise HTTPException(
            status_code=400,
            detail="fecha inválida: debe ser YYYY-MM-DD y estar dentro de un rango razonable",
        )
    categoria = normalize_category(payload.categoria, "es")
    wallet = await resolve_wallet(payload.wallet_id)
    ccy = (payload.currency or wallet["currency"]).upper()
    row = {
        "monto": float(payload.monto),
        "comercio": payload.comercio.strip() or "Unknown",
        "categoria": categoria,
        "fecha": payload.fecha,
    }
    saved = await insert_gasto(row)
    await insert_gasto_meta(saved.get("id"), wallet["_id"], ccy)
    saved["wallet_id"] = wallet["_id"]
    saved["currency"] = ccy
    return {"saved": saved}


@router.post("/gastos/delete")
async def delete_gasto(payload: DeleteGastoRequest):
    if payload.id is not None:
        deleted = await delete_gasto_by_id(payload.id)
        # Clean up the parallel wallet metadata so per-wallet totals
        # don't include the orphaned row on the next fetch.
        await db.gasto_meta.delete_one({"_id": payload.id})
        return {"deleted": deleted, "by": "id"}
    if payload.created_at:
        deleted = await delete_gasto_by_created_at(payload.created_at)
        return {"deleted": deleted, "by": "created_at"}
    raise HTTPException(status_code=400, detail="id o created_at requerido")


@router.post("/gastos/update")
async def update_gasto(payload: UpdateGastoRequest):
    if not payload.created_at:
        raise HTTPException(status_code=400, detail="created_at requerido")
    patch: dict = {}
    if payload.monto is not None:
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
        patch["categoria"] = normalize_category(payload.categoria, "es")
    if payload.fecha is not None:
        if not is_valid_fecha(payload.fecha):
            raise HTTPException(
                status_code=400,
                detail="fecha inválida: debe ser YYYY-MM-DD y estar dentro de un rango razonable",
            )
        patch["fecha"] = payload.fecha
    if not patch:
        raise HTTPException(status_code=400, detail="Nada que actualizar")
    updated = await supabase_update_gasto(payload.created_at, patch)
    return {"updated": updated}
