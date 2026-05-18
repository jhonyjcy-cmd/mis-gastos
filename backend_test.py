"""Backend tests for the new AI endpoints (process-text, parse-sms, advice)
and a smoke check of pre-existing endpoints.

Targets the public ingress URL only (EXPO_PUBLIC_BACKEND_URL) — never
localhost. All inserted rows are cleaned up via POST /api/gastos/delete.
"""
from __future__ import annotations

import os
import sys
import json
import re
from pathlib import Path
from typing import Any

import requests


def _load_backend_url() -> str:
    env_path = Path("/app/frontend/.env")
    txt = env_path.read_text(encoding="utf-8")
    for line in txt.splitlines():
        line = line.strip()
        if line.startswith("EXPO_PUBLIC_BACKEND_URL"):
            _, _, val = line.partition("=")
            return val.strip().strip('"').strip("'").rstrip("/")
    raise RuntimeError("EXPO_PUBLIC_BACKEND_URL not found in /app/frontend/.env")


BACKEND_URL = _load_backend_url()
API = f"{BACKEND_URL}/api"

RESULTS: list[tuple[str, bool, str]] = []
INSERTED_IDS: list[Any] = []


def record(name: str, ok: bool, reason: str) -> None:
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name} — {reason}")
    RESULTS.append((name, ok, reason))


def _safe_get(d: dict, key: str, default=None):
    return d.get(key, default) if isinstance(d, dict) else default


def _track_inserted(saved: Any) -> None:
    if isinstance(saved, dict) and "id" in saved and saved["id"] is not None:
        INSERTED_IDS.append(saved["id"])


# ---------------- Tests ----------------
def test_process_text_es() -> None:
    name = "POST /api/process-text (es)"
    try:
        body = {"text": "Almuerzo en Subway por 12.500 pesos", "lang": "es"}
        r = requests.post(f"{API}/process-text", json=body, timeout=60)
        if r.status_code != 200:
            return record(name, False, f"status={r.status_code} body={r.text[:300]}")
        data = r.json()
        extracted = _safe_get(data, "extracted") or {}
        saved = _safe_get(data, "saved") or {}
        monto = float(extracted.get("monto", 0) or 0)
        comercio = str(extracted.get("comercio", ""))
        categoria = str(extracted.get("categoria", ""))
        fecha = str(extracted.get("fecha", ""))
        _track_inserted(saved)

        problems = []
        if not (11000 <= monto <= 14000):
            problems.append(f"monto={monto} not ~12500")
        if "subway" not in comercio.lower():
            problems.append(f"comercio='{comercio}' missing Subway")
        es_cats = {
            "Comida", "Transporte", "Compras", "Entretenimiento",
            "Servicios", "Salud", "Educación", "Hogar", "Viajes", "Otros",
        }
        if categoria not in es_cats:
            problems.append(f"categoria='{categoria}' not in Spanish set")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", fecha):
            problems.append(f"fecha='{fecha}' not YYYY-MM-DD")
        if problems:
            return record(name, False, "; ".join(problems) + f" | extracted={extracted}")
        record(
            name, True,
            f"monto={monto} comercio='{comercio}' categoria='{categoria}' fecha={fecha} saved.id={saved.get('id')}",
        )
    except Exception as e:
        record(name, False, f"exception: {e}")


def test_parse_sms_es() -> None:
    name = "POST /api/parse-sms (es)"
    try:
        body = {
            "sms_text": "BANCOLOMBIA Compra por $45.300 en RAPPI 15/05 19:48",
            "lang": "es",
        }
        r = requests.post(f"{API}/parse-sms", json=body, timeout=60)
        if r.status_code != 200:
            return record(name, False, f"status={r.status_code} body={r.text[:300]}")
        data = r.json()
        extracted = _safe_get(data, "extracted") or {}
        saved = _safe_get(data, "saved") or {}
        monto = float(extracted.get("monto", 0) or 0)
        comercio = str(extracted.get("comercio", ""))
        categoria = str(extracted.get("categoria", ""))
        fecha = str(extracted.get("fecha", ""))
        _track_inserted(saved)

        problems = []
        if not (44000 <= monto <= 47000):
            problems.append(f"monto={monto} not ~45300")
        if "rappi" not in comercio.lower():
            problems.append(f"comercio='{comercio}' missing RAPPI")
        es_cats = {
            "Comida", "Transporte", "Compras", "Entretenimiento",
            "Servicios", "Salud", "Educación", "Hogar", "Viajes", "Otros",
        }
        if categoria not in es_cats:
            problems.append(f"categoria='{categoria}' not in Spanish set")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", fecha):
            problems.append(f"fecha='{fecha}' not YYYY-MM-DD")
        if problems:
            return record(name, False, "; ".join(problems) + f" | extracted={extracted}")
        record(
            name, True,
            f"monto={monto} comercio='{comercio}' categoria='{categoria}' fecha={fecha} saved.id={saved.get('id')}",
        )
    except Exception as e:
        record(name, False, f"exception: {e}")


REQUIRED_ADVICE_METRICS = [
    "spent", "budget", "pace", "day_of_month",
    "days_in_month", "days_remaining", "transactions", "top_categories",
]


def _check_advice_payload(data: dict) -> list[str]:
    problems = []
    if "advice" not in data:
        problems.append("missing 'advice' key")
    elif not isinstance(data["advice"], str):
        problems.append(f"advice not str (type={type(data['advice']).__name__})")
    for key in REQUIRED_ADVICE_METRICS:
        if key not in data:
            problems.append(f"missing metric '{key}'")
            continue
        if key == "top_categories":
            if not isinstance(data[key], list):
                problems.append(f"{key} not list")
            continue
        if not isinstance(data[key], (int, float)):
            problems.append(f"{key} not numeric (got {type(data[key]).__name__}={data[key]!r})")
    return problems


def test_advice_es() -> None:
    name = "GET /api/advice?lang=es"
    try:
        r = requests.get(f"{API}/advice", params={"lang": "es"}, timeout=90)
        if r.status_code != 200:
            return record(name, False, f"status={r.status_code} body={r.text[:300]}")
        data = r.json()
        problems = _check_advice_payload(data)
        # advice may legitimately be "" if no transactions this month; otherwise should be non-empty
        if data.get("transactions", 0) > 0 and not str(data.get("advice", "")).strip():
            problems.append("advice empty despite transactions>0")
        if problems:
            return record(name, False, "; ".join(problems) + f" | keys={list(data.keys())}")
        advice = str(data.get("advice", ""))
        record(
            name, True,
            f"advice_len={len(advice)} txns={data.get('transactions')} spent={data.get('spent')} budget={data.get('budget')} pace={data.get('pace')} top={data.get('top_categories')} sample='{advice[:80]}'",
        )
    except Exception as e:
        record(name, False, f"exception: {e}")


def test_advice_en() -> None:
    name = "GET /api/advice?lang=en"
    try:
        r = requests.get(f"{API}/advice", params={"lang": "en"}, timeout=90)
        if r.status_code != 200:
            return record(name, False, f"status={r.status_code} body={r.text[:300]}")
        data = r.json()
        problems = _check_advice_payload(data)
        advice = str(data.get("advice", ""))
        # If we have transactions, advice should be in English. Heuristic:
        # check for at least one common English word; reject if dominated by
        # obvious Spanish markers.
        if data.get("transactions", 0) > 0:
            if not advice.strip():
                problems.append("advice empty despite transactions>0")
            else:
                lower = advice.lower()
                spanish_markers = [" estás ", " estas ", " gastado ", " presupuesto ", " días ", " dias ", " mes ", " ahorrar ", "¡", "¿"]
                if any(m in f" {lower} " for m in spanish_markers):
                    problems.append(f"advice looks Spanish, not English: '{advice[:120]}'")
        if problems:
            return record(name, False, "; ".join(problems))
        record(
            name, True,
            f"advice_len={len(advice)} txns={data.get('transactions')} sample='{advice[:80]}'",
        )
    except Exception as e:
        record(name, False, f"exception: {e}")


def test_gastos() -> None:
    name = "GET /api/gastos"
    try:
        r = requests.get(f"{API}/gastos", timeout=30)
        if r.status_code != 200:
            return record(name, False, f"status={r.status_code} body={r.text[:200]}")
        data = r.json()
        if "gastos" not in data or not isinstance(data["gastos"], list):
            return record(name, False, f"missing 'gastos' list, got keys={list(data.keys())}")
        record(name, True, f"count={len(data['gastos'])}")
    except Exception as e:
        record(name, False, f"exception: {e}")


def test_summary() -> None:
    name = "GET /api/summary"
    try:
        r = requests.get(f"{API}/summary", timeout=30)
        if r.status_code != 200:
            return record(name, False, f"status={r.status_code} body={r.text[:200]}")
        data = r.json()
        required = {"spent", "monthly_budget", "percentage", "month", "count"}
        missing = required - set(data.keys())
        if missing:
            return record(name, False, f"missing keys: {missing}")
        record(name, True, f"spent={data['spent']} budget={data['monthly_budget']} pct={data['percentage']} count={data['count']}")
    except Exception as e:
        record(name, False, f"exception: {e}")


def test_budget() -> None:
    name = "GET /api/budget"
    try:
        r = requests.get(f"{API}/budget", timeout=30)
        if r.status_code != 200:
            return record(name, False, f"status={r.status_code} body={r.text[:200]}")
        data = r.json()
        if "monthly_budget" not in data or not isinstance(data["monthly_budget"], (int, float)):
            return record(name, False, f"invalid monthly_budget: {data}")
        record(name, True, f"monthly_budget={data['monthly_budget']}")
    except Exception as e:
        record(name, False, f"exception: {e}")


def cleanup_inserted() -> None:
    if not INSERTED_IDS:
        print("\n[cleanup] no inserted rows to delete")
        return
    print(f"\n[cleanup] deleting {len(INSERTED_IDS)} inserted row(s): {INSERTED_IDS}")
    for row_id in INSERTED_IDS:
        try:
            r = requests.post(
                f"{API}/gastos/delete",
                json={"id": row_id},
                timeout=30,
            )
            ok = r.status_code == 200
            print(f"  - id={row_id}: status={r.status_code} body={r.text[:120]}")
            if not ok:
                record(f"cleanup id={row_id}", False, f"status={r.status_code}")
        except Exception as e:
            print(f"  - id={row_id}: exception {e}")
            record(f"cleanup id={row_id}", False, f"exception: {e}")


def main() -> int:
    print(f"Backend URL: {API}\n")
    # Pre-existing endpoints first (cheap)
    test_gastos()
    test_summary()
    test_budget()
    # New endpoints
    test_process_text_es()
    test_parse_sms_es()
    test_advice_es()
    test_advice_en()
    # Cleanup
    cleanup_inserted()

    print("\n================= SUMMARY =================")
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    failed = sum(1 for _, ok, _ in RESULTS if not ok)
    for name, ok, reason in RESULTS:
        print(f"  {'PASS' if ok else 'FAIL'} - {name}: {reason}")
    print(f"\n{passed} passed / {failed} failed / {len(RESULTS)} total")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
