"""
Backend tests for P1 input validations on Mis Gastos API.
See review_request in test_result.md for full spec.
"""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

import requests

ENV_PATH = "/app/frontend/.env"
BASE = None
with open(ENV_PATH) as f:
    for line in f:
        if line.startswith("EXPO_PUBLIC_BACKEND_URL"):
            BASE = line.split("=", 1)[1].strip().strip('"')
            break

if not BASE:
    print("FATAL: EXPO_PUBLIC_BACKEND_URL not found in /app/frontend/.env")
    sys.exit(2)

API = f"{BASE}/api"
TIMEOUT = 60
print(f"Using API base: {API}\n")

today = datetime.now(timezone.utc).date()
TODAY_ISO = today.isoformat()
FUTURE_TOO_FAR = (today + timedelta(days=10)).isoformat()

results = []
created_ids = []
original_budget = None


def excerpt(body, n=300):
    try:
        return json.dumps(body)[:n]
    except Exception:
        return str(body)[:n]


def record(name, passed, status, body):
    flag = "PASS" if passed else "FAIL"
    print(f"[{flag}] {name} -- HTTP {status} -- {excerpt(body)}")
    results.append((name, passed, status, body))


def req(method, path, **kw):
    url = f"{API}{path}"
    try:
        r = requests.request(method, url, timeout=TIMEOUT, **kw)
    except Exception as e:
        return 0, {"error": str(e)}
    try:
        body = r.json()
    except Exception:
        body = {"raw": r.text}
    return r.status_code, body


# ---------- Step 0: discover wallet & current budget ----------
print("=== Step 0: discovery ===")
status, body = req("GET", "/wallets")
record("GET /api/wallets (discover COP wallet)", status == 200, status, body)
cop_wallet_id = None
if status == 200:
    for w in body.get("wallets", []):
        if (w.get("currency") or "").upper() == "COP":
            cop_wallet_id = w.get("_id") or w.get("id")
            break
    if not cop_wallet_id and body.get("wallets"):
        cop_wallet_id = body["wallets"][0].get("_id") or body["wallets"][0].get("id")

if not cop_wallet_id:
    print("FATAL: no wallet available for tests")
    sys.exit(2)
print(f"  Using wallet_id={cop_wallet_id}\n")

status, body = req("GET", "/budget")
record("GET /api/budget (capture original)", status == 200, status, body)
if status == 200:
    original_budget = float(body.get("monthly_budget", 500.0))
print(f"  Original budget={original_budget}\n")


# ---------- Step 1: POST /api/gastos ----------
print("=== Step 1: POST /api/gastos manual create validations ===\n")

payload_1a = {
    "monto": 12.50,
    "comercio": "Test Valid",
    "categoria": "Comida",
    "fecha": TODAY_ISO,
    "wallet_id": cop_wallet_id,
    "currency": "COP",
}
status, body = req("POST", "/gastos", json=payload_1a)
ok = status == 200 and abs(float(body.get("saved", {}).get("monto", 0)) - 12.50) < 0.001
record("1a happy path monto=12.50 fecha=today", ok, status, body)
saved_1a = body.get("saved", {}) if status == 200 else {}
if saved_1a.get("id") is not None:
    created_ids.append(saved_1a["id"])

# 1b negative
payload = {**payload_1a, "monto": -5}
status, body = req("POST", "/gastos", json=payload)
detail = str(body.get("detail", "")).lower()
ok = (400 <= status < 500) and ("monto" in detail or "greater" in detail or status == 422)
record("1b negative monto=-5", ok, status, body)

# 1c overflow
payload = {**payload_1a, "monto": 1e10}
status, body = req("POST", "/gastos", json=payload)
detail = str(body.get("detail", "")).lower()
ok = status == 400 and "excede" in detail
record("1c overflow monto=1e10", ok, status, body)

# 1d bad fecha format
payload = {**payload_1a, "fecha": "not-a-date"}
status, body = req("POST", "/gastos", json=payload)
ok = 400 <= status < 500
record("1d bad fecha format='not-a-date'", ok, status, body)

# 1e impossible fecha 1899
payload = {**payload_1a, "fecha": "1899-12-30"}
status, body = req("POST", "/gastos", json=payload)
detail = str(body.get("detail", "")).lower()
ok = status == 400 and "fecha" in detail and ("inv" in detail)
record("1e impossible fecha 1899-12-30", ok, status, body)

# 1f future-too-far
payload = {**payload_1a, "fecha": FUTURE_TOO_FAR}
status, body = req("POST", "/gastos", json=payload)
detail = str(body.get("detail", "")).lower()
ok = status == 400 and "fecha" in detail and "inv" in detail
record(f"1f future-too-far fecha={FUTURE_TOO_FAR}", ok, status, body)

# 1g calendar-impossible 2026-02-31
payload = {**payload_1a, "fecha": "2026-02-31"}
status, body = req("POST", "/gastos", json=payload)
detail = str(body.get("detail", "")).lower()
ok = status == 400 and "fecha" in detail and "inv" in detail
record("1g calendar-impossible fecha=2026-02-31", ok, status, body)

# 1h unknown category -> clamp to fallback
payload = {**payload_1a, "categoria": "Snacks", "comercio": "Test Cat Clamp"}
status, body = req("POST", "/gastos", json=payload)
saved_cat = body.get("saved", {}).get("categoria") if status == 200 else None
ok = status == 200 and saved_cat in ("Otros", "Others") and saved_cat != "Snacks"
record(f"1h unknown category 'Snacks' clamped (saved.categoria={saved_cat!r})", ok, status, body)
if status == 200 and body.get("saved", {}).get("id") is not None:
    created_ids.append(body["saved"]["id"])


# ---------- Step 2: POST /api/gastos/update ----------
print("\n=== Step 2: POST /api/gastos/update validations ===\n")

status, body = req("GET", "/gastos")
created_at_1a = None
if status == 200 and saved_1a:
    sid_1a = saved_1a.get("id")
    for r in body.get("gastos", []):
        if r.get("id") == sid_1a:
            created_at_1a = r.get("created_at")
            break
print(f"  Row 1a created_at={created_at_1a}\n")

if not created_at_1a:
    record("2.setup: could not find created_at for 1a row", False, status, body)
else:
    # 2a
    p = {"created_at": created_at_1a, "monto": 99.99}
    status, body = req("POST", "/gastos/update", json=p)
    updated_monto = None
    if status == 200:
        try:
            updated_monto = float(body.get("updated", {}).get("monto"))
        except Exception:
            pass
    ok = status == 200 and updated_monto is not None and abs(updated_monto - 99.99) < 0.001
    record("2a happy update monto=99.99", ok, status, body)

    # 2b
    p = {"created_at": created_at_1a, "monto": -1}
    status, body = req("POST", "/gastos/update", json=p)
    detail = str(body.get("detail", "")).lower()
    ok = status == 400 and "monto" in detail
    record("2b negative monto patch=-1", ok, status, body)

    # 2c
    p = {"created_at": created_at_1a, "monto": 1e10}
    status, body = req("POST", "/gastos/update", json=p)
    detail = str(body.get("detail", "")).lower()
    ok = status == 400 and "excede" in detail
    record("2c overflow monto patch=1e10", ok, status, body)

    # 2d
    p = {"created_at": created_at_1a, "fecha": "3050-01-01"}
    status, body = req("POST", "/gastos/update", json=p)
    detail = str(body.get("detail", "")).lower()
    ok = status == 400 and "fecha" in detail and "inv" in detail
    record("2d impossible fecha patch=3050-01-01", ok, status, body)

    # 2e unknown cat -> 200 coerced
    p = {"created_at": created_at_1a, "categoria": "WeirdCategory"}
    status, body = req("POST", "/gastos/update", json=p)
    ok_status = status == 200
    coerced_cat = None
    if status == 200:
        s2, b2 = req("GET", "/gastos")
        for r in b2.get("gastos", []):
            if r.get("created_at") == created_at_1a:
                coerced_cat = r.get("categoria")
                break
    ok = ok_status and coerced_cat in ("Otros", "Others") and coerced_cat != "WeirdCategory"
    record(f"2e unknown category patch 'WeirdCategory' (coerced={coerced_cat!r})", ok, status, body)

    # 2f empty patch
    p = {"created_at": created_at_1a}
    status, body = req("POST", "/gastos/update", json=p)
    detail = str(body.get("detail", "")).lower()
    ok = status == 400 and "nada" in detail
    record("2f empty patch (only created_at)", ok, status, body)


# ---------- Step 3: POST /api/budget ----------
print("\n=== Step 3: POST /api/budget validations ===\n")

status, body = req("POST", "/budget", json={"monthly_budget": 2000000})
ok = status == 200 and abs(float(body.get("monthly_budget", 0)) - 2000000) < 0.001
record("3a happy budget=2000000", ok, status, body)

status, body = req("POST", "/budget", json={"monthly_budget": -1})
ok = status == 400
record("3b negative budget=-1", ok, status, body)

status, body = req("POST", "/budget", json={"monthly_budget": 1e10})
detail = str(body.get("detail", "")).lower()
ok = status == 400 and "excede" in detail
record("3c overflow budget=1e10", ok, status, body)

if original_budget is not None:
    status, body = req("POST", "/budget", json={"monthly_budget": original_budget})
    record(f"3d restore original budget={original_budget}", status == 200, status, body)


# ---------- Step 4: POST /api/process-text ----------
print("\n=== Step 4: POST /api/process-text end-to-end ===\n")
english_cats = [
    "Food", "Transport", "Shopping", "Entertainment", "Services",
    "Health", "Education", "Home", "Travel", "Others",
]
status, body = req(
    "POST", "/process-text",
    json={"text": "Pizza por 25.50 dólares hoy", "lang": "en"},
)
extracted = body.get("extracted", {}) if status == 200 else {}
try:
    monto_val = float(extracted.get("monto", 0))
except Exception:
    monto_val = 0
monto_ok = abs(monto_val - 25.50) < 0.5
cat_ok = extracted.get("categoria") in english_cats
fecha_ok = extracted.get("fecha") == TODAY_ISO
date_found_ok = bool(extracted.get("date_found", False))
ok = status == 200 and monto_ok and cat_ok and fecha_ok and date_found_ok
record(
    f"4 process-text 'Pizza 25.50 USD hoy' lang=en "
    f"(monto={extracted.get('monto')}, cat={extracted.get('categoria')!r}, "
    f"fecha={extracted.get('fecha')}, date_found={extracted.get('date_found')})",
    ok, status, body,
)
if status == 200 and body.get("saved", {}).get("id") is not None:
    created_ids.append(body["saved"]["id"])


# ---------- CLEANUP ----------
print("\n=== Cleanup: delete test rows ===\n")
for sid in created_ids:
    status, body = req("POST", "/gastos/delete", json={"id": sid})
    print(f"  DELETE id={sid} -> HTTP {status} body={excerpt(body, 120)}")


# ---------- SUMMARY ----------
print("\n" + "=" * 60)
print("SUMMARY")
print("=" * 60)
passed = sum(1 for _, ok, _, _ in results if ok)
total = len(results)
hard_fails = [r for r in results if r[2] >= 500]
print(f"Passed: {passed}/{total}")
if hard_fails:
    print(f"HARD FAILS (5xx): {len(hard_fails)}")
    for n, _, s, b in hard_fails:
        print(f"  [{s}] {n} | {excerpt(b, 150)}")
print()
for n, ok, s, b in results:
    flag = "OK" if ok else "XX"
    print(f"  [{flag}] {n} (HTTP {s})")

sys.exit(0 if passed == total else 1)
