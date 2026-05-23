"""Aggregates every domain router under a single APIRouter.

The top-level `server.py` only imports `routes.api_router` and mounts
it — nothing else. Keeps `server.py` ultra-thin and pleasant to read.
"""
from fastapi import APIRouter

from routes import (
    account,
    advice,
    ai_receipt,
    ai_text,
    budget,
    gastos,
    meta,
    wallets,
)

api_router = APIRouter(prefix="/api")

for mod in (meta, gastos, budget, wallets, ai_receipt, ai_text, advice, account):
    api_router.include_router(mod.router)
