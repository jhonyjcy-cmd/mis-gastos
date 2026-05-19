"""Backend tests for the wallets/multi-currency feature.

Run: python /app/backend_test.py
Only tests against the public ingress URL from EXPO_PUBLIC_BACKEND_URL.
"""

import json
import os
import sys
import re
import time
from typing import Any

import httpx


def _read_backend_url() -> str:
    env_path = "/app/frontend/.env"
    with open(env_path, "r") as f:
        for line in f:
            line = line.strip()
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                return line.split("=", 1)[1].strip().strip('"')
    raise RuntimeError("EXPO_PUBLIC_BACKEND_URL not found in /app/frontend/.env")


BASE = _read_backend_url().rstrip("/") + "/api"
print(f"[setup] Backend base URL: {BASE}\n")

results = []  # list of (name, ok, detail)


def record(name: str, ok: bool, detail: str = "") -> None:
    status = "PASS" if ok else "FAIL"
    print(f"  [{status}] {name}: {detail}")
    results.append((name, ok, detail))


def jdump(o: Any) -> str:
    try:
        return json.dumps(o, ensure_ascii=False)[:500]
    except Exception:
        return str(o)[:500]


def http_get(path: str, **kw) -> httpx.Response:
    return httpx.get(BASE + path, timeout=60.0, **kw)


def http_post(path: str, json_body=None, **kw) -> httpx.Response:
    return httpx.post(BASE + path, json=json_body, timeout=60.0, **kw)


def http_patch(path: str, json_body=None, **kw) -> httpx.Response:
    return httpx.patch(BASE + path, json=json_body, timeout=60.0, **kw)


def http_delete(path: str, **kw) -> httpx.Response:
    return httpx.delete(BASE + path, timeout=60.0, **kw)


# =====================================================================
# 1. GET /api/wallets — schema + default invariants
# =====================================================================
print("\n===== 1) GET /api/wallets — initial state =====")
default_wallet_id = None
default_wallet_currency = None
try:
    r = http_get("/wallets")
    assert r.status_code == 200, f"status={r.status_code} body={r.text[:300]}"
    body = r.json()
    assert isinstance(body, dict) and "wallets" in body, f"missing 'wallets' key: {jdump(body)}"
    wallets = body["wallets"]
    assert isinstance(wallets, list) and len(wallets) >= 1, f"expected >=1 wallets"
    required = {"id", "name", "currency", "color", "icon", "is_default", "created_at", "spent_month", "transactions"}
    for w in wallets:
        missing = required - set(w.keys())
        assert not missing, f"wallet missing keys {missing}: {jdump(w)}"
        assert isinstance(w["id"], str) and len(w["id"]) >= 8, f"bad id: {w['id']}"
        assert w["currency"].isupper(), f"currency not upper: {w['currency']}"
        assert isinstance(w["is_default"], bool), f"is_default not bool"
        assert isinstance(w["transactions"], int), f"transactions not int"
        assert isinstance(w["spent_month"], (int, float)), f"spent_month not number"
    defaults = [w for w in wallets if w["is_default"]]
    assert len(defaults) == 1, f"expected exactly 1 default, got {len(defaults)}"
    default_wallet_id = defaults[0]["id"]
    default_wallet_currency = defaults[0]["currency"]
    record("GET /api/wallets schema + 1 default", True,
           f"{len(wallets)} wallets, default={defaults[0]['name']} id={default_wallet_id} ccy={default_wallet_currency}")
except AssertionError as e:
    record("GET /api/wallets schema + 1 default", False, str(e))
except Exception as e:
    record("GET /api/wallets schema + 1 default", False, f"exception: {e}")


# =====================================================================
# 2. POST /api/wallets — create / validation / duplicate
# =====================================================================
print("\n===== 2) POST /api/wallets — create + validate =====")
created_eur_wallet_id = None
# 2a. valid create with lowercase currency that should be normalised
try:
    pre = http_get("/wallets").json().get("wallets", [])
    for w in pre:
        if w["currency"] in ("EUR", "GBP") and not w["is_default"]:
            httpx.delete(BASE + f"/wallets/{w['id']}", timeout=30.0)
    r = http_post("/wallets", {"name": "Test Wallet EUR", "currency": "eur"})
    assert r.status_code == 200, f"status={r.status_code} body={r.text[:300]}"
    body = r.json()
    assert "wallet" in body, f"missing 'wallet' key: {jdump(body)}"
    w = body["wallet"]
    assert w["currency"] == "EUR", f"currency not normalised to EUR: {w['currency']}"
    assert w["name"] == "Test Wallet EUR", f"name mismatch: {w['name']}"
    created_eur_wallet_id = w["id"]
    record("POST /api/wallets valid (lowercase normalised)", True, f"id={created_eur_wallet_id} ccy={w['currency']}")
except AssertionError as e:
    record("POST /api/wallets valid (lowercase normalised)", False, str(e))
except Exception as e:
    record("POST /api/wallets valid (lowercase normalised)", False, f"exception: {e}")

# 2b. duplicate currency → 409
try:
    r = http_post("/wallets", {"name": "Other", "currency": "EUR"})
    assert r.status_code == 409, f"expected 409, got {r.status_code}: {r.text[:300]}"
    body = r.json()
    detail = str(body.get("detail", ""))
    assert "EUR" in detail.upper() or "moneda" in detail.lower() or "currency" in detail.lower(), \
        f"detail should mention currency: {detail!r}"
    record("POST /api/wallets duplicate currency → 409", True, f"detail={detail!r}")
except AssertionError as e:
    record("POST /api/wallets duplicate currency → 409", False, str(e))
except Exception as e:
    record("POST /api/wallets duplicate currency → 409", False, f"exception: {e}")

# 2c. empty name → 400
try:
    r = http_post("/wallets", {"name": "", "currency": "GBP"})
    assert r.status_code == 400, f"expected 400, got {r.status_code}: {r.text[:300]}"
    detail = str(r.json().get("detail", ""))
    record("POST /api/wallets empty name → 400", True, f"detail={detail!r}")
except AssertionError as e:
    record("POST /api/wallets empty name → 400", False, str(e))
except Exception as e:
    record("POST /api/wallets empty name → 400", False, f"exception: {e}")

# 2d. invalid currency (too long) → 400
try:
    r = http_post("/wallets", {"name": "X", "currency": "TOOLONG"})
    assert r.status_code == 400, f"expected 400, got {r.status_code}: {r.text[:300]}"
    detail = str(r.json().get("detail", ""))
    record("POST /api/wallets invalid currency length → 400", True, f"detail={detail!r}")
except AssertionError as e:
    record("POST /api/wallets invalid currency length → 400", False, str(e))
except Exception as e:
    record("POST /api/wallets invalid currency length → 400", False, f"exception: {e}")


# =====================================================================
# 3. PATCH /api/wallets/{id}
# =====================================================================
print("\n===== 3) PATCH /api/wallets/{id} =====")
# 3a. rename
try:
    assert created_eur_wallet_id, "need EUR wallet id from previous step"
    r = http_patch(f"/wallets/{created_eur_wallet_id}", {"name": "Renamed"})
    assert r.status_code == 200, f"status={r.status_code} body={r.text[:300]}"
    body = r.json()
    assert body["wallet"]["name"] == "Renamed", f"name not updated: {body}"
    record("PATCH /api/wallets/{id} rename", True, f"new name={body['wallet']['name']}")
except AssertionError as e:
    record("PATCH /api/wallets/{id} rename", False, str(e))
except Exception as e:
    record("PATCH /api/wallets/{id} rename", False, f"exception: {e}")

# 3b. set default
new_default_id = None
try:
    assert created_eur_wallet_id, "need EUR wallet id"
    r = http_patch(f"/wallets/{created_eur_wallet_id}", {"is_default": True})
    assert r.status_code == 200, f"status={r.status_code} body={r.text[:300]}"
    body = r.json()
    assert body["wallet"]["is_default"] is True, f"is_default not True: {body}"
    g = http_get("/wallets").json()["wallets"]
    defaults = [w for w in g if w["is_default"]]
    assert len(defaults) == 1, f"expected exactly 1 default, got {len(defaults)}"
    assert defaults[0]["id"] == created_eur_wallet_id, f"default should be patched one, got {defaults[0]['id']}"
    new_default_id = defaults[0]["id"]
    record("PATCH /api/wallets/{id} set_default + invariant", True, f"new default={new_default_id}")
except AssertionError as e:
    record("PATCH /api/wallets/{id} set_default + invariant", False, str(e))
except Exception as e:
    record("PATCH /api/wallets/{id} set_default + invariant", False, f"exception: {e}")

# Restore original default
try:
    if default_wallet_id and new_default_id and new_default_id != default_wallet_id:
        rr = http_patch(f"/wallets/{default_wallet_id}", {"is_default": True})
        assert rr.status_code == 200, f"restore default failed: {rr.text[:300]}"
        print(f"  [restore] default restored to {default_wallet_id}")
except Exception as e:
    print(f"  [restore-warn] {e}")

# 3c. empty payload → 400
try:
    assert created_eur_wallet_id
    r = http_patch(f"/wallets/{created_eur_wallet_id}", {})
    assert r.status_code == 400, f"expected 400, got {r.status_code}: {r.text[:300]}"
    detail = str(r.json().get("detail", ""))
    record("PATCH /api/wallets/{id} empty payload → 400", True, f"detail={detail!r}")
except AssertionError as e:
    record("PATCH /api/wallets/{id} empty payload → 400", False, str(e))
except Exception as e:
    record("PATCH /api/wallets/{id} empty payload → 400", False, f"exception: {e}")

# 3d. unknown id → 404
try:
    r = http_patch("/wallets/does-not-exist", {"name": "Nope"})
    assert r.status_code == 404, f"expected 404, got {r.status_code}: {r.text[:300]}"
    detail = str(r.json().get("detail", ""))
    record("PATCH /api/wallets/{unknown} → 404", True, f"detail={detail!r}")
except AssertionError as e:
    record("PATCH /api/wallets/{unknown} → 404", False, str(e))
except Exception as e:
    record("PATCH /api/wallets/{unknown} → 404", False, f"exception: {e}")


# =====================================================================
# 4. DELETE /api/wallets/{id}
# =====================================================================
print("\n===== 4) DELETE /api/wallets/{id} =====")

# 4a. cannot delete the default → 400
try:
    assert default_wallet_id
    r = http_delete(f"/wallets/{default_wallet_id}")
    assert r.status_code == 400, f"expected 400, got {r.status_code}: {r.text[:300]}"
    detail = str(r.json().get("detail", ""))
    record("DELETE default wallet → 400", True, f"detail={detail!r}")
except AssertionError as e:
    record("DELETE default wallet → 400", False, str(e))
except Exception as e:
    record("DELETE default wallet → 400", False, f"exception: {e}")

# 4b. cannot delete a wallet with linked gastos → 409
linked_wallet_id = None
linked_gasto_id = None
try:
    pre = http_get("/wallets").json().get("wallets", [])
    for w in pre:
        if w["currency"] == "JPY" and not w["is_default"]:
            httpx.delete(BASE + f"/wallets/{w['id']}", timeout=30.0)
    r = http_post("/wallets", {"name": "Linked Test JPY", "currency": "JPY"})
    assert r.status_code == 200, f"create JPY wallet failed: {r.text[:300]}"
    linked_wallet_id = r.json()["wallet"]["id"]
    g = http_post("/gastos", {
        "monto": 1500.0, "comercio": "Ramen Test", "categoria": "Comida",
        "fecha": "2026-05-19", "wallet_id": linked_wallet_id, "currency": "JPY",
    })
    assert g.status_code == 200, f"create gasto failed: {g.text[:300]}"
    saved = g.json()["saved"]
    linked_gasto_id = saved.get("id")
    assert linked_gasto_id is not None, f"no id in saved: {saved}"
    r2 = http_delete(f"/wallets/{linked_wallet_id}")
    assert r2.status_code == 409, f"expected 409, got {r2.status_code}: {r2.text[:300]}"
    detail = str(r2.json().get("detail", ""))
    assert "gasto" in detail.lower(), f"detail should mention gastos: {detail!r}"
    record("DELETE wallet with linked gastos → 409", True, f"detail={detail!r}")
except AssertionError as e:
    record("DELETE wallet with linked gastos → 409", False, str(e))
except Exception as e:
    record("DELETE wallet with linked gastos → 409", False, f"exception: {e}")

# Cleanup the linked gasto
try:
    if linked_gasto_id is not None:
        c = http_post("/gastos/delete", {"id": linked_gasto_id})
        print(f"  [cleanup] deleted gasto id={linked_gasto_id}: {c.json()}")
except Exception as e:
    print(f"  [cleanup-warn] could not delete linked gasto: {e}")

# 4c. successful delete of an empty non-default wallet → 200
try:
    assert linked_wallet_id, "need linked_wallet_id"
    r = http_delete(f"/wallets/{linked_wallet_id}")
    assert r.status_code == 200, f"status={r.status_code} body={r.text[:300]}"
    body = r.json()
    assert body.get("deleted") == 1, f"expected deleted=1: {body}"
    record("DELETE empty non-default wallet → 200", True, f"body={body}")
except AssertionError as e:
    record("DELETE empty non-default wallet → 200", False, str(e))
except Exception as e:
    record("DELETE empty non-default wallet → 200", False, f"exception: {e}")

# 4d. unknown id → 404
try:
    r = http_delete("/wallets/totally-unknown-uuid-xyz")
    assert r.status_code == 404, f"expected 404, got {r.status_code}: {r.text[:300]}"
    detail = str(r.json().get("detail", ""))
    record("DELETE unknown wallet → 404", True, f"detail={detail!r}")
except AssertionError as e:
    record("DELETE unknown wallet → 404", False, str(e))
except Exception as e:
    record("DELETE unknown wallet → 404", False, f"exception: {e}")


# =====================================================================
# 5. POST /api/process-text — wallet association
# =====================================================================
print("\n===== 5) POST /api/process-text (wallet association) =====")
pt_gasto_id = None
try:
    assert default_wallet_id
    payload = {
        "text": "Almuerzo en Subway 12500",
        "lang": "es",
        "wallet_id": default_wallet_id,
        "currency": "COP",
    }
    r = http_post("/process-text", payload)
    assert r.status_code == 200, f"status={r.status_code} body={r.text[:300]}"
    body = r.json()
    assert body.get("wallet_id") == default_wallet_id, f"top-level wallet_id mismatch: {body.get('wallet_id')}"
    assert body.get("currency") == "COP", f"top-level currency mismatch: {body.get('currency')}"
    saved = body.get("saved", {})
    assert saved.get("wallet_id") == default_wallet_id, f"saved.wallet_id mismatch: {saved.get('wallet_id')}"
    assert saved.get("currency") == "COP", f"saved.currency mismatch: {saved.get('currency')}"
    pt_gasto_id = saved.get("id")
    assert pt_gasto_id is not None, f"saved.id missing: {saved}"
    record("POST /api/process-text returns wallet_id+currency", True,
           f"wallet_id={body['wallet_id']} ccy={body['currency']} extracted={body.get('extracted')}")
except AssertionError as e:
    record("POST /api/process-text returns wallet_id+currency", False, str(e))
except Exception as e:
    record("POST /api/process-text returns wallet_id+currency", False, f"exception: {e}")

try:
    if pt_gasto_id is not None:
        c = http_post("/gastos/delete", {"id": pt_gasto_id})
        print(f"  [cleanup] deleted process-text gasto id={pt_gasto_id}: {c.json()}")
except Exception as e:
    print(f"  [cleanup-warn] {e}")


# =====================================================================
# 6. POST /api/gastos — manual create
# =====================================================================
print("\n===== 6) POST /api/gastos manual =====")
manual_id = None
try:
    assert default_wallet_id
    payload = {
        "monto": 50.0, "comercio": "Test", "categoria": "Comida",
        "fecha": "2026-05-19", "wallet_id": default_wallet_id, "currency": "COP",
    }
    r = http_post("/gastos", payload)
    assert r.status_code == 200, f"status={r.status_code} body={r.text[:300]}"
    body = r.json()
    saved = body.get("saved", {})
    assert saved.get("monto") in (50.0, 50), f"monto mismatch: {saved.get('monto')}"
    assert saved.get("wallet_id") == default_wallet_id, f"wallet_id mismatch: {saved.get('wallet_id')}"
    assert saved.get("currency") == "COP", f"currency mismatch: {saved.get('currency')}"
    manual_id = saved.get("id")
    assert manual_id is not None, f"saved.id missing"
    record("POST /api/gastos valid manual create", True, f"id={manual_id} saved={jdump(saved)}")
except AssertionError as e:
    record("POST /api/gastos valid manual create", False, str(e))
except Exception as e:
    record("POST /api/gastos valid manual create", False, f"exception: {e}")

try:
    r = http_post("/gastos", {
        "monto": -10, "comercio": "Bad", "categoria": "Comida",
        "fecha": "2026-05-19", "wallet_id": default_wallet_id, "currency": "COP",
    })
    assert r.status_code == 400, f"expected 400, got {r.status_code}: {r.text[:300]}"
    detail = str(r.json().get("detail", ""))
    record("POST /api/gastos negative monto → 400", True, f"detail={detail!r}")
except AssertionError as e:
    record("POST /api/gastos negative monto → 400", False, str(e))
except Exception as e:
    record("POST /api/gastos negative monto → 400", False, f"exception: {e}")

try:
    r = http_post("/gastos", {
        "monto": 5, "comercio": "Bad", "categoria": "Comida",
        "fecha": "not-a-date", "wallet_id": default_wallet_id, "currency": "COP",
    })
    assert r.status_code == 400, f"expected 400, got {r.status_code}: {r.text[:300]}"
    detail = str(r.json().get("detail", ""))
    record("POST /api/gastos bad date → 400", True, f"detail={detail!r}")
except AssertionError as e:
    record("POST /api/gastos bad date → 400", False, str(e))
except Exception as e:
    record("POST /api/gastos bad date → 400", False, f"exception: {e}")

try:
    if manual_id is not None:
        c = http_post("/gastos/delete", {"id": manual_id})
        print(f"  [cleanup] deleted manual gasto id={manual_id}: {c.json()}")
except Exception as e:
    print(f"  [cleanup-warn] {e}")


# =====================================================================
# 7. Auto-bootstrap + backfill checks
# =====================================================================
print("\n===== 7) Auto-bootstrap + backfill =====")
try:
    r = http_get("/wallets")
    assert r.status_code == 200, f"status={r.status_code}"
    body = r.json()
    wallets = body["wallets"]
    defaults = [w for w in wallets if w["is_default"]]
    assert len(defaults) == 1, f"expected exactly 1 default wallet, got {len(defaults)}"
    assert any(w["id"] == default_wallet_id for w in wallets), \
        f"original default {default_wallet_id} disappeared!"
    record("Auto-bootstrap: 1 default wallet still exists", True,
           f"default id={defaults[0]['id']} name={defaults[0]['name']}")
except AssertionError as e:
    record("Auto-bootstrap: 1 default wallet still exists", False, str(e))
except Exception as e:
    record("Auto-bootstrap: 1 default wallet still exists", False, f"exception: {e}")

try:
    r = http_get("/gastos")
    assert r.status_code == 200, f"status={r.status_code}"
    body = r.json()
    gs = body.get("gastos", [])
    print(f"  [info] {len(gs)} gastos returned")
    missing = []
    for g in gs:
        if "wallet_id" not in g or "currency" not in g or not g.get("wallet_id"):
            missing.append(g.get("id"))
    assert not missing, f"{len(missing)} gastos missing wallet_id/currency: ids={missing[:5]}"
    if gs:
        sample = gs[0]
        record("Backfill: every gasto has wallet_id+currency", True,
               f"sample: id={sample.get('id')} wallet={sample.get('wallet_id')} ccy={sample.get('currency')}")
    else:
        record("Backfill: every gasto has wallet_id+currency", True, "no gastos to verify (empty table)")
except AssertionError as e:
    record("Backfill: every gasto has wallet_id+currency", False, str(e))
except Exception as e:
    record("Backfill: every gasto has wallet_id+currency", False, f"exception: {e}")


# =====================================================================
# 8. Regression sanity
# =====================================================================
print("\n===== 8) Regression sanity =====")
for path in ("/budget", "/summary"):
    try:
        r = http_get(path)
        assert r.status_code == 200, f"status={r.status_code} body={r.text[:200]}"
        record(f"GET {path} → 200", True, f"body keys={list(r.json().keys())}")
    except AssertionError as e:
        record(f"GET {path} → 200", False, str(e))
    except Exception as e:
        record(f"GET {path} → 200", False, f"exception: {e}")


# Final cleanup: delete created EUR wallet to keep environment clean.
try:
    if created_eur_wallet_id:
        # First make sure it's not the default
        g = http_get("/wallets").json()["wallets"]
        is_def = next((w["is_default"] for w in g if w["id"] == created_eur_wallet_id), False)
        if not is_def:
            r = http_delete(f"/wallets/{created_eur_wallet_id}")
            print(f"  [final-cleanup] deleted EUR test wallet: {r.status_code} {r.text[:120]}")
except Exception as e:
    print(f"  [final-cleanup-warn] {e}")


# =====================================================================
print("\n" + "=" * 70)
print("RESULTS")
print("=" * 70)
passed = sum(1 for _, ok, _ in results if ok)
failed = sum(1 for _, ok, _ in results if not ok)
for name, ok, detail in results:
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}")
    if not ok:
        print(f"      -> {detail}")
print(f"\nTotal: {passed} passed, {failed} failed (out of {len(results)})")
sys.exit(0 if failed == 0 else 1)
