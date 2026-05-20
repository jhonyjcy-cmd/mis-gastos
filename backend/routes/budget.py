"""Budget and summary endpoints.

The budget is stored in MongoDB's `settings` collection under the
fixed `_id="budget"` document so we don't need a real schema. The
summary cross-references Supabase rows + the budget to give the
client a single pre-computed snapshot.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException

from core.config import MAX_MONTO_VALUE
from core.db import db
from core.supabase import list_gastos
from models import BudgetUpdate

router = APIRouter()


@router.get("/budget")
async def get_budget():
    doc = await db.settings.find_one({"_id": "budget"}, {"_id": 0})
    if not doc:
        return {"monthly_budget": 500.0}
    return {"monthly_budget": float(doc.get("monthly_budget", 500.0))}


@router.post("/budget")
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


@router.get("/summary")
async def get_summary():
    rows = await list_gastos()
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
