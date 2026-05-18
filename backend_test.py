"""Backend tests for the gastos (expenses) API.

Tests:
  1. GET  /api/gastos
  2. GET  /api/summary
  3. GET  /api/budget
  4. POST /api/budget
  5. POST /api/process-receipt with a tiny 1x1 JPEG (and lang=es)

The backend URL is read from /app/frontend/.env (EXPO_PUBLIC_BACKEND_URL).
"""

import os
import sys
import time
import json
import uuid
import base64
from pathlib import Path

import httpx


def _read_backend_url() -> str:
    env_path = Path("/app/frontend/.env")
    for line in env_path.read_text().splitlines():
        line = line.strip()
        if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            v = line.split("=", 1)[1].strip().strip('"').strip("'")
            return v.rstrip("/")
    raise RuntimeError("EXPO_PUBLIC_BACKEND_URL not found in /app/frontend/.env")


BASE = _read_backend_url() + "/api"
print(f"[setup] Backend base URL: {BASE}")


# Tiny 1x1 px JPEG (provided in review request)
TINY_JPEG_B64 = (
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ"
    "EBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQ"
    "EBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wA"
    "ARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAr/xAAUEAEAAAAAAA"
    "AAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAA"
    "AAAAD/2gAMAwEAAhEDEQA/AL+f/9k="
)


results = []


def record(name: str, ok: bool, detail: str = ""):
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name}: {detail}")
    results.append((name, ok, detail))


def test_get_gastos(client: httpx.Client):
    try:
        r = client.get(f"{BASE}/gastos", timeout=30)
        ok = r.status_code == 200
        body = r.json() if ok else None
        if ok and isinstance(body, dict) and "gastos" in body and isinstance(body["gastos"], list):
            record("GET /api/gastos", True, f"200 OK, {len(body['gastos'])} rows")
            return body["gastos"]
        record("GET /api/gastos", False, f"status={r.status_code} body={r.text[:200]}")
    except Exception as e:
        record("GET /api/gastos", False, f"exception={e}")
    return None


def test_get_summary(client: httpx.Client):
    try:
        r = client.get(f"{BASE}/summary", timeout=30)
        if r.status_code != 200:
            record("GET /api/summary", False, f"status={r.status_code} body={r.text[:200]}")
            return None
        body = r.json()
        required = {"spent", "monthly_budget", "percentage", "month", "count"}
        missing = required - set(body.keys())
        if missing:
            record("GET /api/summary", False, f"missing keys: {missing}, body={body}")
            return None
        record("GET /api/summary", True, f"keys ok: spent={body['spent']} budget={body['monthly_budget']} pct={body['percentage']} month={body['month']} count={body['count']}")
        return body
    except Exception as e:
        record("GET /api/summary", False, f"exception={e}")
    return None


def test_get_budget(client: httpx.Client):
    try:
        r = client.get(f"{BASE}/budget", timeout=30)
        if r.status_code != 200:
            record("GET /api/budget", False, f"status={r.status_code} body={r.text[:200]}")
            return None
        body = r.json()
        if "monthly_budget" not in body:
            record("GET /api/budget", False, f"missing monthly_budget, body={body}")
            return None
        try:
            v = float(body["monthly_budget"])
        except Exception:
            record("GET /api/budget", False, f"monthly_budget not a float: {body}")
            return None
        record("GET /api/budget", True, f"monthly_budget={v}")
        return v
    except Exception as e:
        record("GET /api/budget", False, f"exception={e}")
    return None


def test_post_budget(client: httpx.Client, original: float | None):
    target = 2000000.0
    try:
        r = client.post(f"{BASE}/budget", json={"monthly_budget": target}, timeout=30)
        if r.status_code != 200:
            record("POST /api/budget", False, f"status={r.status_code} body={r.text[:200]}")
            return
        body = r.json()
        if abs(float(body.get("monthly_budget", 0)) - target) > 0.001:
            record("POST /api/budget", False, f"response did not echo budget: {body}")
            return
        # Verify persistence with a GET
        r2 = client.get(f"{BASE}/budget", timeout=30)
        if r2.status_code != 200 or abs(float(r2.json().get("monthly_budget", 0)) - target) > 0.001:
            record("POST /api/budget", False, f"persistence check failed: GET={r2.text[:200]}")
            return
        record("POST /api/budget", True, f"persisted budget={target}")
    except Exception as e:
        record("POST /api/budget", False, f"exception={e}")
    finally:
        # Restore the original budget so we don't trash real settings
        if original is not None:
            try:
                client.post(f"{BASE}/budget", json={"monthly_budget": original}, timeout=30)
                print(f"[cleanup] Restored monthly_budget to {original}")
            except Exception as e:
                print(f"[cleanup] WARN: failed to restore budget: {e}")


def test_process_receipt(client: httpx.Client):
    """POST /api/process-receipt with the tiny 1x1 JPEG.

    Acceptable outcomes:
      - 200 + {extracted, saved}: success path (LLM returned something parsable).
      - 422 or 502: LLM rejected the image. Must NOT be a 500.
    """
    inserted_id = None
    try:
        payload = {"image_base64": TINY_JPEG_B64, "lang": "es"}
        r = client.post(f"{BASE}/process-receipt", json=payload, timeout=120)
        sc = r.status_code
        try:
            body = r.json()
        except Exception:
            body = None
        if sc == 200:
            if not isinstance(body, dict) or "extracted" not in body or "saved" not in body:
                record("POST /api/process-receipt", False, f"200 but missing keys, body={str(body)[:300]}")
                return None
            extracted = body.get("extracted") or {}
            saved = body.get("saved") or {}
            inserted_id = saved.get("id") if isinstance(saved, dict) else None
            record(
                "POST /api/process-receipt",
                True,
                f"200 OK extracted={extracted} saved.id={inserted_id}",
            )
            return inserted_id
        if sc in (422, 502):
            record(
                "POST /api/process-receipt",
                True,
                f"clean {sc} (LLM rejected tiny image as expected): {str(body)[:200]}",
            )
            return None
        # 500 / other → fail
        record(
            "POST /api/process-receipt",
            False,
            f"unexpected status={sc} body={r.text[:300]}",
        )
        return None
    except Exception as e:
        record("POST /api/process-receipt", False, f"exception={e}")
        return None
    finally:
        if inserted_id is not None:
            try:
                rd = client.post(
                    f"{BASE}/gastos/delete",
                    json={"id": inserted_id},
                    timeout=30,
                )
                print(f"[cleanup] delete inserted id={inserted_id} -> {rd.status_code} {rd.text[:120]}")
            except Exception as e:
                print(f"[cleanup] WARN: failed to delete inserted id={inserted_id}: {e}")


def main():
    with httpx.Client() as client:
        # 1. List
        test_get_gastos(client)
        # 2. Summary
        test_get_summary(client)
        # 3. Budget GET (capture for restore)
        original_budget = test_get_budget(client)
        # 4. Budget POST + persistence + restore
        test_post_budget(client, original_budget)
        # 5. Process receipt with tiny image + cleanup
        test_process_receipt(client)

    print("\n=== SUMMARY ===")
    fails = [r for r in results if not r[1]]
    for name, ok, detail in results:
        print(f"  {'PASS' if ok else 'FAIL'}  {name}  -- {detail}")
    print(f"\n{len(results) - len(fails)}/{len(results)} passed.")
    sys.exit(0 if not fails else 1)


if __name__ == "__main__":
    main()
