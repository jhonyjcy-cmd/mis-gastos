"""Defensive input validators used by every write-path endpoint.

All helpers are PURE — no DB access, no LLM calls — so they can run
inside a synchronous Pydantic validator or a request handler equally.
"""
import json
import re
from datetime import datetime, timezone
from typing import Optional

from core.config import (
    MAX_FECHA_OFFSET_DAYS,
    MIN_FECHA,
    NON_DECIMAL_CURRENCIES,
)
from core.i18n import CATEGORIES_BY_LANG

# Union of every category string we know (across all 11 languages).
# Built once at import time so handlers can do O(1) `c in ALL_CATEGORIES`.
ALL_CATEGORIES: set[str] = {
    c for cats in CATEGORIES_BY_LANG.values() for c in cats
}


def is_valid_fecha(s: str) -> bool:
    """True iff `s` is YYYY-MM-DD, calendar-real, AND within
    [MIN_FECHA, today + MAX_FECHA_OFFSET_DAYS].

    Used to reject impossible AI/user dates before they touch the DB.
    """
    if not s or not isinstance(s, str):
        return False
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", s):
        return False
    try:
        d = datetime.strptime(s, "%Y-%m-%d").date()
    except ValueError:
        # e.g. "2026-02-31" matches the regex but raises here.
        return False
    try:
        min_d = datetime.strptime(MIN_FECHA, "%Y-%m-%d").date()
    except ValueError:
        min_d = d
    today = datetime.now(timezone.utc).date()
    max_d = today.fromordinal(today.toordinal() + MAX_FECHA_OFFSET_DAYS)
    return min_d <= d <= max_d


def normalize_category(c: str | None, lang: str | None = "es") -> str:
    """Map an arbitrary categoria string onto a canonical enum value.

    1. Exact match across all 11 languages → return as-is.
    2. Case-insensitive match → return canonical capitalisation.
    3. Unknown → return the user's language-appropriate "Others" so the
       donut chart and category filters keep working.
    """
    if c and isinstance(c, str):
        stripped = c.strip()
        if stripped in ALL_CATEGORIES:
            return stripped
        low = stripped.lower()
        for known in ALL_CATEGORIES:
            if known.lower() == low:
                return known
    lang_key = (lang or "es").lower()
    fallback_list = CATEGORIES_BY_LANG.get(lang_key, CATEGORIES_BY_LANG["es"])
    return fallback_list[-1]  # "Others" / "Otros" / …


def parse_json_from_llm(text: str) -> dict:
    """Best-effort JSON extraction from a raw LLM response.
    Strips ```json fences and locates the first balanced {…} block.
    """
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    match = re.search(r"\{[\s\S]*\}", text)
    if match:
        text = match.group(0)
    return json.loads(text)


def normalize_monto(raw, currency_hint: Optional[str] = None) -> float:
    """Convert the LLM's `monto` into a sensible float, defensively.

    Supports both numeric and string inputs. Distinguishes thousand
    separators from decimal separators using "last token of 1-2 digits
    is decimal" rule. For non-decimal currencies (COP/JPY/KRW…) we
    additionally rescue the LATAM "X.YYY meant X*1000+YYY" artefact.
    """
    ccy = (currency_hint or "").upper()
    apply_thousands_rescue = ccy == "" or ccy in NON_DECIMAL_CURRENCIES

    # --- String path ---
    if isinstance(raw, str):
        s = raw.strip().replace(" ", "")
        if not s:
            return 0.0
        s = re.sub(r"[^\d.,-]", "", s)
        if not s or s in {".", ",", "-"}:
            return 0.0
        last_sep = max(s.rfind("."), s.rfind(","))
        if last_sep == -1:
            try:
                return float(s)
            except Exception:
                return 0.0
        tail = s[last_sep + 1:]
        if len(tail) in (1, 2) and tail.isdigit():
            decimal = "." + tail
            integer = re.sub(r"[.,]", "", s[:last_sep])
            try:
                return float(integer + decimal)
            except Exception:
                return 0.0
        digits = re.sub(r"[.,]", "", s)
        try:
            return float(digits)
        except Exception:
            return 0.0

    # --- Numeric path ---
    try:
        n = float(raw)
    except Exception:
        return 0.0
    if n < 0:
        return 0.0
    if apply_thousands_rescue:
        s = f"{n:.10f}".rstrip("0").rstrip(".")
        if "." in s:
            int_part, dec_part = s.split(".")
            if len(dec_part) == 3 and int_part.isdigit() and 1 <= int(int_part) <= 999:
                return float(int_part + dec_part)
    return n
