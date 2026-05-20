"""Thin async client for the Supabase REST API.

We deliberately use httpx directly (no supabase-py SDK) so the backend
stays in full control of the network layer and avoids a heavy extra
dependency. Every helper returns plain dicts/lists ready for JSON
serialisation.
"""
from typing import List
from urllib.parse import quote

import httpx
from fastapi import HTTPException

from core.config import SUPABASE_KEY, SUPABASE_URL, logger


def _headers() -> dict:
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


async def insert_gasto(gasto: dict) -> dict:
    """Whitelist canonical columns only — extras like `date_found` or
    `detected_currency` are AI metadata that lives in MongoDB instead."""
    payload = {
        "monto": float(gasto.get("monto", 0)),
        "comercio": str(gasto.get("comercio", "Unknown")).strip() or "Unknown",
        "categoria": str(gasto.get("categoria", "Otros")).strip() or "Otros",
        "fecha": str(gasto.get("fecha", "")).strip(),
    }
    url = f"{SUPABASE_URL}/rest/v1/gastos"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.post(url, json=payload, headers=_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase insert error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    data = r.json()
    return data[0] if isinstance(data, list) and data else data


async def list_gastos() -> List[dict]:
    url = (
        f"{SUPABASE_URL}/rest/v1/gastos?select=*"
        "&order=fecha.desc,created_at.desc"
    )
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.get(url, headers=_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase list error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    return r.json()


async def delete_gasto_by_created_at(created_at: str) -> int:
    url = f"{SUPABASE_URL}/rest/v1/gastos?created_at=eq.{quote(created_at, safe='')}"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.delete(url, headers=_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase delete error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    data = r.json() if r.text else []
    return len(data) if isinstance(data, list) else 0


async def delete_gasto_by_id(row_id) -> int:
    """Preferred over created_at — primary-key indexed lookup."""
    url = f"{SUPABASE_URL}/rest/v1/gastos?id=eq.{row_id}"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.delete(url, headers=_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase delete-by-id error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    data = r.json() if r.text else []
    return len(data) if isinstance(data, list) else 0


async def update_gasto(created_at: str, patch: dict) -> dict:
    url = f"{SUPABASE_URL}/rest/v1/gastos?created_at=eq.{quote(created_at, safe='')}"
    async with httpx.AsyncClient(timeout=20.0) as hc:
        r = await hc.patch(url, json=patch, headers=_headers())
    if r.status_code >= 400:
        logger.error(f"Supabase update error: {r.status_code} {r.text}")
        raise HTTPException(status_code=502, detail=f"Supabase error: {r.text}")
    data = r.json() if r.text else []
    return data[0] if isinstance(data, list) and data else {}
