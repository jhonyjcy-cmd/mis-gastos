"""Backend regression test suite — post P2 refactor (2026-05-20).

Re-runs the 21 P1 validation tests + every read endpoint + wallet CRUD
to confirm the server.py split into core/ + models/ + routes/ kept the
public HTTP contract byte-for-byte identical.
"""
from __future__ import annotations

import json
import os
import sys
from datetime import date, timedelta
from typing import Any

import requests

BASE = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://spending-lens-10.preview.emergentagent.com",
).rstrip("/")
API = f"{BASE}/api"
TIMEOUT = 60

PASS: list[str] = []
FAIL: list[str] = []
created_gasto_ids: list[int] = []
created_wallet_ids: list[str] = []
original_budget: float | None = None


def log(tag: str, name: str, status: int, body_excerpt: str) -> None:
    excerpt = body_excerpt[:200].replace("\n", " ")
    line = f"  [{tag}] {name} → HTTP {status} :: {excerpt}"
    print(line)


def _record(name: str, ok: bool, status: int, excerpt: str) -> None:
    log("PASS" if ok else "FAIL", name, status, excerpt)
    (PASS if ok else FAIL).append(name)


def expect_status(name: str, resp: requests.Response, allowed: list[int]) -> bool:
    try:
        body = resp.text
    except Exception:
        body = ""
    ok = resp.status_code in allowed
    _record(name, ok, resp.status_code, body)
    return ok


def expect_json_keys(name: str, resp: requests.Response, keys: list[str]) -> tuple[bool, dict]:
    try:
        data = resp.json()
    except Exception:
        _record(name, False, resp.status_code, resp.text)
        return False, {}
    missing = [k for k in keys if k not in data]
    if resp.status_code == 200 and not missing:
        _record(name, True, 200, json.dumps(data)[:200])
        return True, data
    _record(name, False, resp.status_code, f"missing={missing} body={json.dumps(data)[:200]}")
    return False, data


# ----------------------- A) Read endpoints -----------------------
def test_a_smoke_reads() -> None:
    print("\n== A) Read endpoints (smoke) ==")
    r = requests.get(f"{API}/", timeout=TIMEOUT)
    ok, d = expect_json_keys("A1 GET /api/", r, ["status", "service"])
    if ok and (d.get("status") != "ok" or d.get("service") != "gastos-api"):
        FAIL.append("A1 GET /api/ content")
        PASS.remove("A1 GET /api/")

    r = requests.get(f"{API}/wallets", timeout=TIMEOUT)
    ok, d = expect_json_keys("A2 GET /api/wallets", r, ["wallets"])
    if ok:
        wallets = d.get("wallets", [])
        if not wallets:
            _record("A2 wallets non-empty", False, 200, "wallets=[]")
        else:
            sample = wallets[0]
            missing = [k for k in ("spent_month", "transactions") if k not in sample]
            if missing:
                _record("A2 wallet shape (spent_month/transactions)", False, 200, f"missing={missing}")
            else:
                _record("A2 wallet shape (spent_month/transactions)", True, 200, json.dumps(sample)[:200])

    r = requests.get(f"{API}/gastos", timeout=TIMEOUT)
    ok, d = expect_json_keys("A3 GET /api/gastos", r, ["gastos"])
    if ok:
        rows = d.get("gastos", [])
        if rows:
            row = rows[0]
            for fld in ("wallet_id", "currency"):
                if fld not in row:
                    _record(f"A3 gasto row has {fld}", False, 200, json.dumps(row)[:200])
                else:
                    _record(f"A3 gasto row has {fld}", True, 200, str(row.get(fld)))

    r = requests.get(f"{API}/budget", timeout=TIMEOUT)
    ok, d = expect_json_keys("A4 GET /api/budget", r, ["monthly_budget"])
    if ok:
        global original_budget
        original_budget = float(d["monthly_budget"])
        if not isinstance(d["monthly_budget"], (int, float)):
            _record("A4 monthly_budget float", False, 200, str(d["monthly_budget"]))
        else:
            _record("A4 monthly_budget float", True, 200, str(d["monthly_budget"]))

    r = requests.get(f"{API}/summary", timeout=TIMEOUT)
    expect_json_keys(
        "A5 GET /api/summary",
        r,
        ["spent", "monthly_budget", "percentage", "month", "count"],
    )

    for lang in ("es", "en"):
        r = requests.get(f"{API}/advice", params={"lang": lang}, timeout=TIMEOUT)
        ok, d = expect_json_keys(
            f"A6/7 GET /api/advice?lang={lang}",
            r,
            ["advice", "spent", "budget", "pace", "day_of_month", "days_in_month",
             "days_remaining", "transactions", "top_categories"],
        )


# ----------------------- B) POST /api/gastos validation matrix -----------------------
def _get_default_wallet_id() -> str:
    r = requests.get(f"{API}/wallets", timeout=TIMEOUT)
    wallets = r.json().get("wallets", [])
    for w in wallets:
        if w.get("is_default") and w.get("currency") == "COP":
            return w["id"]
    # Fallback: first wallet
    return wallets[0]["id"] if wallets else ""


def test_b_post_gastos() -> None:
    print("\n== B) POST /api/gastos validation matrix ==")
    today = date.today().isoformat()
    wid = _get_default_wallet_id()

    # 1a happy
    payload = {"monto": 12.50, "comercio": "Refactor Test 1a", "categoria": "Comida",
               "fecha": today, "wallet_id": wid, "currency": "COP"}
    r = requests.post(f"{API}/gastos", json=payload, timeout=TIMEOUT)
    if r.status_code == 200:
        saved = r.json().get("saved", {})
        ok = abs(float(saved.get("monto", 0)) - 12.5) < 1e-6
        _record("B1a happy monto=12.50", ok, 200, json.dumps(saved)[:200])
        if saved.get("id"):
            created_gasto_ids.append(saved["id"])
    else:
        _record("B1a happy monto=12.50", False, r.status_code, r.text[:200])

    # 1b negative
    p = {**payload, "monto": -5}
    r = requests.post(f"{API}/gastos", json=p, timeout=TIMEOUT)
    body = r.text.lower()
    ok = r.status_code == 422 and "monto" in body
    _record("B1b monto=-5 → 422 Pydantic", ok, r.status_code, r.text[:200])

    # 1c overflow
    p = {**payload, "monto": 1e10}
    r = requests.post(f"{API}/gastos", json=p, timeout=TIMEOUT)
    ok = r.status_code == 400 and "excede" in r.text.lower()
    _record("B1c monto=1e10 → 400 excede", ok, r.status_code, r.text[:200])

    # 1d bad date pattern
    p = {**payload, "fecha": "not-a-date"}
    r = requests.post(f"{API}/gastos", json=p, timeout=TIMEOUT)
    ok = r.status_code == 422
    _record("B1d fecha=not-a-date → 422", ok, r.status_code, r.text[:200])

    # 1e 1899
    p = {**payload, "fecha": "1899-12-30"}
    r = requests.post(f"{API}/gastos", json=p, timeout=TIMEOUT)
    ok = r.status_code == 400 and "fecha inv" in r.text.lower()
    _record("B1e fecha=1899-12-30 → 400 fecha inválida", ok, r.status_code, r.text[:200])

    # 1f future +10d
    fut = (date.today() + timedelta(days=10)).isoformat()
    p = {**payload, "fecha": fut}
    r = requests.post(f"{API}/gastos", json=p, timeout=TIMEOUT)
    ok = r.status_code == 400 and "fecha inv" in r.text.lower()
    _record("B1f fecha=today+10d → 400 fecha inválida", ok, r.status_code, r.text[:200])

    # 1g impossible day
    p = {**payload, "fecha": "2026-02-31"}
    r = requests.post(f"{API}/gastos", json=p, timeout=TIMEOUT)
    ok = r.status_code == 400 and "fecha inv" in r.text.lower()
    _record("B1g fecha=2026-02-31 → 400 fecha inválida", ok, r.status_code, r.text[:200])

    # 1h categoria clamp
    p = {**payload, "categoria": "Snacks"}
    r = requests.post(f"{API}/gastos", json=p, timeout=TIMEOUT)
    if r.status_code == 200:
        saved = r.json().get("saved", {})
        ok = saved.get("categoria") == "Otros"
        _record("B1h categoria=Snacks → saved=Otros", ok, 200, f"categoria={saved.get('categoria')}")
        if saved.get("id"):
            created_gasto_ids.append(saved["id"])
    else:
        _record("B1h categoria=Snacks → 200 Otros", False, r.status_code, r.text[:200])


# ----------------------- C) POST /api/gastos/update -----------------------
def test_c_update_gastos() -> None:
    print("\n== C) POST /api/gastos/update validation matrix ==")
    # Need a row to update. Use the first row from list.
    rows = requests.get(f"{API}/gastos", timeout=TIMEOUT).json().get("gastos", [])
    if not rows:
        _record("C precondition rows exist", False, 0, "no gastos to update")
        return
    target = rows[0]
    created_at = target.get("created_at")
    if not created_at:
        _record("C precondition created_at present", False, 0, json.dumps(target)[:200])
        return
    original_monto = float(target.get("monto", 0))
    original_categoria = target.get("categoria", "Otros")

    # 2a happy
    r = requests.post(f"{API}/gastos/update",
                      json={"created_at": created_at, "monto": 99.99}, timeout=TIMEOUT)
    if r.status_code == 200:
        upd = r.json().get("updated", {})
        ok = abs(float(upd.get("monto", 0)) - 99.99) < 1e-6
        _record("C2a monto=99.99 → 200 updated", ok, 200, json.dumps(upd)[:200])
    else:
        _record("C2a monto=99.99 → 200 updated", False, r.status_code, r.text[:200])

    # 2b negative
    r = requests.post(f"{API}/gastos/update",
                      json={"created_at": created_at, "monto": -1}, timeout=TIMEOUT)
    ok = r.status_code == 400 and ">= 0" in r.text
    _record("C2b monto=-1 → 400 monto debe ser >= 0", ok, r.status_code, r.text[:200])

    # 2c overflow
    r = requests.post(f"{API}/gastos/update",
                      json={"created_at": created_at, "monto": 1e10}, timeout=TIMEOUT)
    ok = r.status_code == 400 and "excede" in r.text.lower()
    _record("C2c monto=1e10 → 400 excede", ok, r.status_code, r.text[:200])

    # 2d future date
    r = requests.post(f"{API}/gastos/update",
                      json={"created_at": created_at, "fecha": "3050-01-01"}, timeout=TIMEOUT)
    ok = r.status_code == 400 and "fecha inv" in r.text.lower()
    _record("C2d fecha=3050-01-01 → 400 fecha inválida", ok, r.status_code, r.text[:200])

    # 2e weird categoria coerced
    r = requests.post(f"{API}/gastos/update",
                      json={"created_at": created_at, "categoria": "WeirdCategory"},
                      timeout=TIMEOUT)
    if r.status_code == 200:
        # Re-fetch and confirm coercion
        rows2 = requests.get(f"{API}/gastos", timeout=TIMEOUT).json().get("gastos", [])
        match = next((r2 for r2 in rows2 if r2.get("created_at") == created_at), {})
        ok = match.get("categoria") == "Otros"
        _record("C2e categoria=WeirdCategory → coerced to Otros", ok, 200,
                f"after categoria={match.get('categoria')}")
    else:
        _record("C2e categoria=WeirdCategory → 200 then Otros", False, r.status_code, r.text[:200])

    # 2f empty patch
    r = requests.post(f"{API}/gastos/update",
                      json={"created_at": created_at}, timeout=TIMEOUT)
    ok = r.status_code == 400 and "Nada que actualizar" in r.text
    _record("C2f empty patch → 400 Nada que actualizar", ok, r.status_code, r.text[:200])

    # Restore original row state (best-effort)
    requests.post(f"{API}/gastos/update", json={
        "created_at": created_at,
        "monto": original_monto,
        "categoria": original_categoria,
    }, timeout=TIMEOUT)


# ----------------------- D) POST /api/budget -----------------------
def test_d_budget() -> None:
    print("\n== D) POST /api/budget validation matrix ==")
    # 3a happy
    r = requests.post(f"{API}/budget", json={"monthly_budget": 2000000}, timeout=TIMEOUT)
    if r.status_code == 200:
        d = r.json()
        ok = abs(float(d.get("monthly_budget", 0)) - 2000000) < 1e-3
        _record("D3a monthly_budget=2000000 → 200", ok, 200, json.dumps(d))
    else:
        _record("D3a monthly_budget=2000000 → 200", False, r.status_code, r.text[:200])

    # 3b negative
    r = requests.post(f"{API}/budget", json={"monthly_budget": -1}, timeout=TIMEOUT)
    ok = r.status_code == 400 and "positivo" in r.text.lower()
    _record("D3b monthly_budget=-1 → 400 presupuesto positivo", ok, r.status_code, r.text[:200])

    # 3c overflow
    r = requests.post(f"{API}/budget", json={"monthly_budget": 1e10}, timeout=TIMEOUT)
    ok = r.status_code == 400 and "excede" in r.text.lower()
    _record("D3c monthly_budget=1e10 → 400 excede", ok, r.status_code, r.text[:200])

    # 3d restore original
    if original_budget is not None:
        r = requests.post(f"{API}/budget", json={"monthly_budget": original_budget}, timeout=TIMEOUT)
        ok = r.status_code == 200
        _record(f"D3d restore original budget={original_budget}", ok, r.status_code, r.text[:200])


# ----------------------- E) POST /api/process-text -----------------------
def test_e_process_text() -> None:
    print("\n== E) POST /api/process-text (AI) ==")
    today = date.today().isoformat()
    payload = {"text": "Pizza por 25.50 dólares hoy", "lang": "en"}
    r = requests.post(f"{API}/process-text", json=payload, timeout=TIMEOUT)
    if r.status_code != 200:
        _record("E POST /api/process-text", False, r.status_code, r.text[:300])
        return
    d = r.json()
    extracted = d.get("extracted", {})
    saved = d.get("saved", {})
    checks = {
        "monto≈25.5": abs(float(extracted.get("monto", 0)) - 25.5) < 1e-6,
        "comercio=Pizza": str(extracted.get("comercio", "")).strip().lower() == "pizza",
        "categoria present": bool(extracted.get("categoria")),
        f"fecha={today}": extracted.get("fecha") == today,
        "date_found=true": extracted.get("date_found") is True,
        "detected_currency=USD": extracted.get("detected_currency") == "USD",
    }
    all_ok = all(checks.values())
    _record(
        "E /process-text extracted shape",
        all_ok,
        200,
        f"checks={checks} extracted={json.dumps(extracted)[:200]}",
    )
    # cleanup
    if saved.get("id"):
        rr = requests.post(f"{API}/gastos/delete", json={"id": saved["id"]}, timeout=TIMEOUT)
        _record(
            "E cleanup delete saved row",
            rr.status_code == 200 and rr.json().get("deleted") == 1,
            rr.status_code,
            rr.text[:200],
        )


# ----------------------- F) Wallet endpoints smoke -----------------------
def test_f_wallets() -> None:
    print("\n== F) Wallet endpoints smoke ==")
    # POST create
    r = requests.post(f"{API}/wallets", json={"name": "TEST_WALLET", "currency": "XAF"}, timeout=TIMEOUT)
    if r.status_code != 200:
        # In case a previous failed run left it behind, list and delete.
        if r.status_code == 409:
            wallets = requests.get(f"{API}/wallets", timeout=TIMEOUT).json().get("wallets", [])
            for w in wallets:
                if w.get("currency") == "XAF":
                    requests.delete(f"{API}/wallets/{w['id']}", timeout=TIMEOUT)
            r = requests.post(f"{API}/wallets", json={"name": "TEST_WALLET", "currency": "XAF"}, timeout=TIMEOUT)
    if r.status_code == 200:
        w = r.json().get("wallet", {})
        keys_needed = ("id", "currency", "color", "icon", "is_default")
        missing = [k for k in keys_needed if k not in w]
        ok = not missing and w.get("currency") == "XAF"
        _record("F POST /api/wallets {XAF}", ok, 200, json.dumps(w)[:200])
        if w.get("id"):
            created_wallet_ids.append(w["id"])
    else:
        _record("F POST /api/wallets {XAF}", False, r.status_code, r.text[:200])
        return

    wid = created_wallet_ids[-1]
    # PATCH rename
    r = requests.patch(f"{API}/wallets/{wid}",
                       json={"name": "TEST_WALLET_RENAMED"}, timeout=TIMEOUT)
    if r.status_code == 200:
        w = r.json().get("wallet", {})
        ok = w.get("name") == "TEST_WALLET_RENAMED"
        _record("F PATCH /api/wallets/{id} rename", ok, 200, json.dumps(w)[:200])
    else:
        _record("F PATCH /api/wallets/{id} rename", False, r.status_code, r.text[:200])

    # DELETE the test wallet
    r = requests.delete(f"{API}/wallets/{wid}", timeout=TIMEOUT)
    if r.status_code == 200 and r.json().get("deleted") == 1:
        _record("F DELETE /api/wallets/{id}", True, 200, r.text[:200])
        created_wallet_ids.remove(wid)
    else:
        _record("F DELETE /api/wallets/{id}", False, r.status_code, r.text[:200])

    # DELETE default COP wallet must be refused
    wallets = requests.get(f"{API}/wallets", timeout=TIMEOUT).json().get("wallets", [])
    default_cop = next((w for w in wallets if w.get("is_default") and w.get("currency") == "COP"), None)
    if not default_cop:
        _record("F precondition default COP wallet exists", False, 0, "not found")
        return
    r = requests.delete(f"{API}/wallets/{default_cop['id']}", timeout=TIMEOUT)
    ok = r.status_code == 400 and "por defecto" in r.text.lower()
    _record("F DELETE default COP → 400 No puedes eliminar la billetera por defecto",
            ok, r.status_code, r.text[:200])


# ----------------------- Cleanup -----------------------
def cleanup() -> None:
    print("\n== Cleanup ==")
    for gid in created_gasto_ids:
        try:
            r = requests.post(f"{API}/gastos/delete", json={"id": gid}, timeout=TIMEOUT)
            print(f"  cleanup gasto id={gid} → {r.status_code} {r.text[:80]}")
        except Exception as e:
            print(f"  cleanup gasto id={gid} failed: {e}")
    for wid in created_wallet_ids:
        try:
            r = requests.delete(f"{API}/wallets/{wid}", timeout=TIMEOUT)
            print(f"  cleanup wallet id={wid} → {r.status_code} {r.text[:80]}")
        except Exception as e:
            print(f"  cleanup wallet id={wid} failed: {e}")


def main() -> int:
    print(f"BASE: {BASE}")
    test_a_smoke_reads()
    test_b_post_gastos()
    test_c_update_gastos()
    test_d_budget()
    test_e_process_text()
    test_f_wallets()
    cleanup()

    print("\n========== SUMMARY ==========")
    print(f"PASS: {len(PASS)}")
    print(f"FAIL: {len(FAIL)}")
    if FAIL:
        print("\nFailed cases:")
        for n in FAIL:
            print(f"  - {n}")
    return 0 if not FAIL else 1


if __name__ == "__main__":
    sys.exit(main())
