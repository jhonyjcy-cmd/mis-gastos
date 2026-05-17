"""Backend tests for new gastos endpoints: POST /api/gastos/delete and POST /api/gastos/update.

We seed rows directly via Supabase REST so tests are fast and deterministic
(without depending on the LLM /process-receipt path). One E2E test still uses
/process-receipt to verify the whole flow (create -> update -> delete).
"""
import base64
import io
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv
from PIL import Image, ImageDraw, ImageFont

# Load Supabase creds from backend/.env for direct seeding
load_dotenv(Path(__file__).resolve().parents[1] / ".env")

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL", "https://spending-lens-10.preview.emergentagent.com"
).rstrip("/")
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "")


def _sb_headers():
    return {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


def _seed_gasto(monto=42.5, comercio="TEST_Seed", categoria="Otros", fecha=None) -> dict:
    """Insert a row directly into Supabase and return the row (incl. created_at)."""
    assert SUPABASE_URL and SUPABASE_KEY, "Supabase env not loaded"
    fecha = fecha or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    payload = {"monto": monto, "comercio": comercio, "categoria": categoria, "fecha": fecha}
    r = requests.post(f"{SUPABASE_URL}/rest/v1/gastos", json=payload, headers=_sb_headers(), timeout=20)
    assert r.status_code in (200, 201), f"seed failed: {r.status_code} {r.text}"
    data = r.json()
    return data[0] if isinstance(data, list) else data


def _sb_find(created_at: str):
    from urllib.parse import quote
    url = f"{SUPABASE_URL}/rest/v1/gastos?created_at=eq.{quote(created_at, safe='')}"
    r = requests.get(url, headers=_sb_headers(), timeout=20)
    return r.json() if r.status_code == 200 else []


def _sb_cleanup(created_at: str):
    from urllib.parse import quote
    url = f"{SUPABASE_URL}/rest/v1/gastos?created_at=eq.{quote(created_at, safe='')}"
    try:
        requests.delete(url, headers=_sb_headers(), timeout=20)
    except Exception:
        pass


# --------- Image helper (kept consistent with image_testing.md rules) ---------
def _make_receipt_image_b64() -> str:
    img = Image.new("RGB", (520, 720), (250, 248, 240))
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
        font_s = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)
    except Exception:
        font = ImageFont.load_default()
        font_s = ImageFont.load_default()
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    d.rectangle([20, 20, 500, 700], outline=(20, 20, 20), width=3)
    d.text((40, 40), "STARBUCKS COFFEE", fill=(0, 0, 0), font=font)
    d.text((40, 80), "Av. Reforma 123, CDMX", fill=(40, 40, 40), font=font_s)
    d.text((40, 130), f"Fecha: {today}", fill=(0, 0, 0), font=font_s)
    d.line([(40, 200), (480, 200)], fill=(0, 0, 0), width=2)
    d.text((40, 220), "1 x Cafe Latte           65.00", fill=(0, 0, 0), font=font_s)
    d.text((40, 250), "1 x Muffin               55.00", fill=(0, 0, 0), font=font_s)
    d.line([(40, 290), (480, 290)], fill=(0, 0, 0), width=1)
    d.text((40, 380), "TOTAL:                   139.20", fill=(10, 80, 10), font=font)
    d.text((40, 440), "Pago: Tarjeta VISA ****1234", fill=(0, 0, 0), font=font_s)
    for i in range(0, 480, 6):
        d.line([(20 + i, 600), (20 + i, 680)], fill=(180 - (i % 40), 180, 200), width=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


# ============== DELETE ==============
class TestDeleteGasto:
    def test_delete_returns_one_and_removes_row(self, api_client):
        row = _seed_gasto(monto=11.11, comercio="TEST_DEL")
        created_at = row["created_at"]
        try:
            r = api_client.post(
                f"{BASE_URL}/api/gastos/delete",
                json={"created_at": created_at},
                timeout=30,
            )
            assert r.status_code == 200, r.text
            body = r.json()
            assert body == {"deleted": 1}, body

            # verify it is actually gone from Supabase
            assert _sb_find(created_at) == [], "row still present after delete"
        finally:
            _sb_cleanup(created_at)

    def test_delete_missing_created_at_returns_400(self, api_client):
        # Empty string -> handler raises 400
        r = api_client.post(f"{BASE_URL}/api/gastos/delete", json={"created_at": ""})
        assert r.status_code == 400, r.text

    def test_delete_missing_field_returns_422(self, api_client):
        # Pydantic missing required field -> 422
        r = api_client.post(f"{BASE_URL}/api/gastos/delete", json={})
        assert r.status_code in (400, 422), r.text

    def test_delete_unknown_created_at_returns_zero(self, api_client):
        bogus = "2000-01-01T00:00:00.000000+00:00"
        r = api_client.post(f"{BASE_URL}/api/gastos/delete", json={"created_at": bogus})
        assert r.status_code == 200, r.text
        assert r.json() == {"deleted": 0}


# ============== UPDATE ==============
class TestUpdateGasto:
    def test_update_full_fields(self, api_client):
        row = _seed_gasto(monto=10.0, comercio="TEST_UPD_FULL", categoria="Otros", fecha="2026-01-01")
        ca = row["created_at"]
        try:
            payload = {
                "created_at": ca,
                "monto": 200.55,
                "comercio": "TEST_UPD_NEW",
                "categoria": "Comida",
                "fecha": "2026-02-15",
            }
            r = api_client.post(f"{BASE_URL}/api/gastos/update", json=payload, timeout=30)
            assert r.status_code == 200, r.text
            j = r.json()
            assert "updated" in j, j
            upd = j["updated"]
            assert float(upd["monto"]) == 200.55
            assert upd["comercio"] == "TEST_UPD_NEW"
            assert upd["categoria"] == "Comida"
            assert upd["fecha"] == "2026-02-15"

            # verify persisted in Supabase
            again = _sb_find(ca)
            assert again, "row missing after update"
            assert again[0]["comercio"] == "TEST_UPD_NEW"
            assert float(again[0]["monto"]) == 200.55
        finally:
            _sb_cleanup(ca)

    def test_update_partial_only_comercio(self, api_client):
        row = _seed_gasto(monto=33.33, comercio="TEST_PART_OLD", categoria="Otros", fecha="2026-01-05")
        ca = row["created_at"]
        try:
            r = api_client.post(
                f"{BASE_URL}/api/gastos/update",
                json={"created_at": ca, "comercio": "TEST_PART_NEW"},
                timeout=30,
            )
            assert r.status_code == 200, r.text
            upd = r.json()["updated"]
            assert upd["comercio"] == "TEST_PART_NEW"
            # untouched fields must remain
            assert float(upd["monto"]) == 33.33
            assert upd["categoria"] == "Otros"
            assert upd["fecha"] == "2026-01-05"
        finally:
            _sb_cleanup(ca)

    def test_update_partial_only_monto(self, api_client):
        row = _seed_gasto(monto=1.0, comercio="TEST_PART_M", categoria="Otros", fecha="2026-01-05")
        ca = row["created_at"]
        try:
            r = api_client.post(
                f"{BASE_URL}/api/gastos/update",
                json={"created_at": ca, "monto": 88.88},
                timeout=30,
            )
            assert r.status_code == 200, r.text
            upd = r.json()["updated"]
            assert float(upd["monto"]) == 88.88
            assert upd["comercio"] == "TEST_PART_M"  # unchanged
        finally:
            _sb_cleanup(ca)

    def test_update_invalid_fecha_returns_400(self, api_client):
        row = _seed_gasto(monto=5.0, comercio="TEST_BADDATE")
        ca = row["created_at"]
        try:
            r = api_client.post(
                f"{BASE_URL}/api/gastos/update",
                json={"created_at": ca, "fecha": "15-02-2026"},
            )
            assert r.status_code == 400, r.text
            assert "YYYY-MM-DD" in r.text
        finally:
            _sb_cleanup(ca)

    def test_update_missing_created_at_returns_400_or_422(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/gastos/update", json={"monto": 10})
        # Pydantic missing required field -> 422 (or 400 if validator catches earlier)
        assert r.status_code in (400, 422), r.text

    def test_update_empty_created_at_returns_400(self, api_client):
        r = api_client.post(
            f"{BASE_URL}/api/gastos/update", json={"created_at": "", "monto": 10}
        )
        assert r.status_code == 400, r.text

    def test_update_nothing_to_update_returns_400(self, api_client):
        row = _seed_gasto(monto=7.0, comercio="TEST_NOOP")
        ca = row["created_at"]
        try:
            r = api_client.post(f"{BASE_URL}/api/gastos/update", json={"created_at": ca})
            assert r.status_code == 400, r.text
            assert "Nada que actualizar" in r.text
        finally:
            _sb_cleanup(ca)


# ============== REGRESSION ==============
class TestRegression:
    def test_root(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/")
        assert r.status_code == 200
        assert r.json().get("status") == "ok"

    def test_budget_roundtrip(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/budget", json={"monthly_budget": 612.5})
        assert r.status_code == 200 and r.json()["monthly_budget"] == 612.5
        r2 = api_client.get(f"{BASE_URL}/api/budget")
        assert r2.status_code == 200 and r2.json()["monthly_budget"] == 612.5
        api_client.post(f"{BASE_URL}/api/budget", json={"monthly_budget": 500.0})

    def test_summary_shape(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/summary")
        assert r.status_code == 200
        j = r.json()
        for k in ("spent", "monthly_budget", "percentage", "month"):
            assert k in j
        assert j["month"] == datetime.now(timezone.utc).strftime("%Y-%m")

    def test_list_gastos(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/gastos")
        assert r.status_code == 200
        assert isinstance(r.json().get("gastos"), list)

    def test_process_receipt_missing_image(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/process-receipt", json={"image_base64": ""})
        assert r.status_code == 400


# ============== E2E ==============
class TestE2E:
    def test_create_via_receipt_update_then_delete(self, api_client):
        # 1) create via /process-receipt
        b64 = _make_receipt_image_b64()
        r = api_client.post(
            f"{BASE_URL}/api/process-receipt", json={"image_base64": b64}, timeout=120
        )
        assert r.status_code == 200, r.text
        saved = r.json()["saved"]
        ca = saved["created_at"]
        try:
            # 2) update via /gastos/update
            new_comercio = "TEST_E2E_EDITED"
            new_monto = 555.55
            r2 = api_client.post(
                f"{BASE_URL}/api/gastos/update",
                json={"created_at": ca, "comercio": new_comercio, "monto": new_monto},
                timeout=30,
            )
            assert r2.status_code == 200, r2.text
            upd = r2.json()["updated"]
            assert upd["comercio"] == new_comercio
            assert float(upd["monto"]) == new_monto

            # 3) verify it shows up in /gastos with new values
            time.sleep(0.4)
            listing = api_client.get(f"{BASE_URL}/api/gastos").json()["gastos"]
            match = [g for g in listing if g.get("created_at") == ca]
            assert match, "edited gasto not found in /gastos"
            assert match[0]["comercio"] == new_comercio
            assert float(match[0]["monto"]) == new_monto

            # 4) delete via /gastos/delete
            r3 = api_client.post(
                f"{BASE_URL}/api/gastos/delete", json={"created_at": ca}, timeout=30
            )
            assert r3.status_code == 200, r3.text
            assert r3.json() == {"deleted": 1}

            # 5) ensure gone from /gastos
            time.sleep(0.4)
            listing2 = api_client.get(f"{BASE_URL}/api/gastos").json()["gastos"]
            assert not [g for g in listing2 if g.get("created_at") == ca], (
                "deleted gasto still present in /gastos"
            )
        finally:
            _sb_cleanup(ca)
