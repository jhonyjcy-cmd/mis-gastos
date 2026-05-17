"""Backend regression tests for Gastos / Receipts API."""
import base64
import io
import os
from datetime import datetime, timezone

import pytest
import requests
from PIL import Image, ImageDraw, ImageFont

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://spending-lens-10.preview.emergentagent.com").rstrip("/")


# -------- helpers --------
def _make_receipt_image_b64() -> str:
    """Build a synthetic but feature-rich PNG receipt (not blank/uniform)."""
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
    d.text((40, 160), "Ticket #00045", fill=(0, 0, 0), font=font_s)
    d.line([(40, 200), (480, 200)], fill=(0, 0, 0), width=2)
    d.text((40, 220), "1 x Cafe Latte           65.00", fill=(0, 0, 0), font=font_s)
    d.text((40, 250), "1 x Muffin               55.00", fill=(0, 0, 0), font=font_s)
    d.line([(40, 290), (480, 290)], fill=(0, 0, 0), width=1)
    d.text((40, 310), "Subtotal:                120.00", fill=(0, 0, 0), font=font_s)
    d.text((40, 340), "IVA 16%:                  19.20", fill=(0, 0, 0), font=font_s)
    d.text((40, 380), "TOTAL:                   139.20", fill=(10, 80, 10), font=font)
    d.text((40, 440), "Pago: Tarjeta VISA ****1234", fill=(0, 0, 0), font=font_s)
    d.text((40, 480), "Gracias por su compra!", fill=(50, 50, 50), font=font_s)
    # textured strip to ensure non-uniform variance
    for i in range(0, 480, 6):
        d.line([(20 + i, 600), (20 + i, 680)], fill=(180 - (i % 40), 180, 200), width=2)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


# -------- 1. Health --------
class TestHealth:
    def test_health(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/")
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("status") == "ok"
        assert j.get("service") == "gastos-api"


# -------- 2. Budget --------
class TestBudget:
    def test_get_budget_default_or_value(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/budget")
        assert r.status_code == 200, r.text
        j = r.json()
        assert "monthly_budget" in j
        assert isinstance(j["monthly_budget"], (int, float))
        assert j["monthly_budget"] >= 0

    def test_post_budget_updates_and_persists(self, api_client):
        new_val = 777.5
        r = api_client.post(f"{BASE_URL}/api/budget", json={"monthly_budget": new_val})
        assert r.status_code == 200, r.text
        assert r.json()["monthly_budget"] == new_val

        r2 = api_client.get(f"{BASE_URL}/api/budget")
        assert r2.status_code == 200
        assert r2.json()["monthly_budget"] == new_val

        # restore default-ish
        api_client.post(f"{BASE_URL}/api/budget", json={"monthly_budget": 500.0})

    def test_post_budget_negative_rejected(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/budget", json={"monthly_budget": -10})
        assert r.status_code == 400


# -------- 3. Summary --------
class TestSummary:
    def test_summary_shape(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/summary")
        assert r.status_code == 200, r.text
        j = r.json()
        for k in ("spent", "monthly_budget", "percentage", "month"):
            assert k in j, f"missing {k}"
        assert isinstance(j["spent"], (int, float))
        assert isinstance(j["monthly_budget"], (int, float))
        assert isinstance(j["percentage"], (int, float))
        assert j["month"] == datetime.now(timezone.utc).strftime("%Y-%m")


# -------- 4. Gastos list --------
class TestGastosList:
    def test_list_gastos(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/gastos")
        assert r.status_code == 200, r.text
        j = r.json()
        assert "gastos" in j
        assert isinstance(j["gastos"], list)


# -------- 5. Process receipt --------
class TestProcessReceipt:
    def test_missing_image_returns_400(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/process-receipt", json={"image_base64": ""})
        assert r.status_code == 400, r.text

    def test_process_receipt_end_to_end(self, api_client):
        # baseline summary & list
        before_summary = api_client.get(f"{BASE_URL}/api/summary").json()
        before_list = api_client.get(f"{BASE_URL}/api/gastos").json()["gastos"]

        b64 = _make_receipt_image_b64()
        r = api_client.post(
            f"{BASE_URL}/api/process-receipt",
            json={"image_base64": b64},
            timeout=90,
        )
        assert r.status_code == 200, r.text
        j = r.json()
        assert "extracted" in j and "saved" in j
        ext = j["extracted"]
        for k in ("monto", "comercio", "categoria", "fecha"):
            assert k in ext, f"missing {k} in extracted"
        assert isinstance(ext["monto"], (int, float))
        assert ext["monto"] > 0, f"monto should be > 0, got {ext}"
        assert ext["fecha"] and len(ext["fecha"]) == 10

        # verify persisted in /gastos
        after_list = api_client.get(f"{BASE_URL}/api/gastos").json()["gastos"]
        assert len(after_list) >= len(before_list) + 1, "new gasto not present in list"

        # verify summary increased when fecha is in current month
        ym = datetime.now(timezone.utc).strftime("%Y-%m")
        if str(ext["fecha"]).startswith(ym):
            after_summary = api_client.get(f"{BASE_URL}/api/summary").json()
            assert after_summary["spent"] >= before_summary["spent"] + ext["monto"] - 0.05, (
                f"summary.spent did not increase by extracted monto: "
                f"before={before_summary['spent']} after={after_summary['spent']} monto={ext['monto']}"
            )
