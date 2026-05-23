"""Account deletion endpoint (Apple App Review requirement).

Apple's App Store guideline 5.1.1(v) requires any app that creates an
account (broadly interpreted to include local-data accounts) to expose
a way for the user to delete it AND all associated data from within
the app. This module exposes a single POST that wipes every piece of
data we hold for the device:

  • Supabase `gastos` table          (all rows)
  • MongoDB `gasto_meta` collection  (all docs)
  • MongoDB `wallets`   collection   (all docs)
  • MongoDB `settings`  collection   (budget + flags)

The endpoint is intentionally aggressive: this app is single-tenant
per device (no auth, no multi-user), so "delete my account" means
"return the backend to a pristine first-launch state". A fresh
default COP wallet is recreated immediately after the wipe so the UI
has something to render the next time the user re-opens the app.
"""
from urllib.parse import quote

import httpx
from fastapi import APIRouter, HTTPException

from core.config import SUPABASE_KEY, SUPABASE_URL, logger
from core.db import db
from core.wallets import ensure_default_wallet

router = APIRouter()


@router.post("/account/delete")
async def delete_account():
    """Wipe every piece of data we hold for this device.

    The order matters: kill Supabase rows FIRST (network call most
    likely to fail), then the local Mongo collections. If Supabase
    rejects the delete we surface the error and DON'T touch Mongo —
    avoids a half-deleted state where the device thinks it has zero
    expenses but Supabase still hosts them.
    """
    deleted = {"gastos": 0, "gasto_meta": 0, "wallets": 0, "settings": 0}

    # --- Supabase: drop every gasto ---
    # PostgREST requires a filter for DELETE, so we use the trivially-true
    # filter `id=gt.0` to match every row without resorting to a stored
    # function. `Prefer: return=representation` echoes back the deleted
    # rows so we can report an accurate count.
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    url = f"{SUPABASE_URL}/rest/v1/gastos?id=gt.{quote('0', safe='')}"
    try:
        async with httpx.AsyncClient(timeout=30.0) as hc:
            r = await hc.delete(url, headers=headers)
        if r.status_code >= 400:
            logger.error(
                "Supabase wipe failed during account delete: %s %s",
                r.status_code, r.text,
            )
            raise HTTPException(
                status_code=502,
                detail=f"Supabase error during account delete: {r.text}",
            )
        data = r.json() if r.text else []
        if isinstance(data, list):
            deleted["gastos"] = len(data)
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Unexpected error wiping Supabase gastos: %s", e)
        raise HTTPException(
            status_code=502,
            detail=f"Network error talking to Supabase: {e}",
        )

    # --- MongoDB: drop every doc in every app-owned collection ---
    res_meta = await db.gasto_meta.delete_many({})
    res_wallets = await db.wallets.delete_many({})
    res_settings = await db.settings.delete_many({})
    deleted["gasto_meta"] = res_meta.deleted_count
    deleted["wallets"] = res_wallets.deleted_count
    deleted["settings"] = res_settings.deleted_count

    # --- Re-seed the default wallet so the UI has a clean canvas on
    #     the next launch. Without this, the first GET /api/wallets
    #     after delete would race the bootstrap and could double-create.
    await ensure_default_wallet()

    logger.info(
        "Account deletion complete: gastos=%d, meta=%d, wallets=%d, settings=%d",
        deleted["gastos"],
        deleted["gasto_meta"],
        deleted["wallets"],
        deleted["settings"],
    )
    return {"deleted": deleted, "status": "ok"}
