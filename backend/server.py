"""FastAPI bootstrap.

Thin file by design — all routes live under /app/backend/routes and
all reusable logic under /app/backend/core. Whenever you need to add a
new endpoint, create a new module in `routes/` and import it from
`routes/__init__.py`.
"""
from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware

from core.config import logger
from core.db import close_client
from core.wallets import backfill_gasto_meta, ensure_default_wallet
from routes import api_router

app = FastAPI()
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
    """Initialise the wallets collection and back-fill any existing
    Supabase gasto rows. Idempotent — safe to run on every cold start.
    """
    try:
        await ensure_default_wallet()
        n = await backfill_gasto_meta()
        if n:
            logger.info("Startup: backfilled %d legacy gastos → default wallet", n)
        else:
            logger.info("Startup: wallets bootstrap OK, no backfill needed")
    except Exception as e:
        # Never block boot if Supabase is unreachable.
        logger.warning("Startup bootstrap skipped: %s", e)


@app.on_event("shutdown")
async def shutdown_db_client():
    close_client()
