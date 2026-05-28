"""Single source of truth for environment-driven configuration.

All constants used as guard rails across the API live here so they can
be tuned in one place. `load_dotenv` is called at import time so any
module that imports `core.config` is guaranteed to have access to the
`.env` values regardless of import order.
"""
import logging
import os
from pathlib import Path

from dotenv import load_dotenv

# Load the backend's .env exactly once. Subsequent imports are free.
ROOT_DIR = Path(__file__).resolve().parent.parent  # /app/backend
load_dotenv(ROOT_DIR / ".env")

# ---- Mongo / Supabase / LLM credentials ----
MONGO_URL: str = os.environ["MONGO_URL"]
DB_NAME: str = os.environ["DB_NAME"]
# LLM credential resolution. We prefer the user's own OPENAI_API_KEY
# (talks to api.openai.com directly via emergentintegrations \u2192 LiteLLM)
# and fall back to the Emergent universal key only when the user
# hasn't provided their own. This lets us keep test coverage on the
# Emergent key in CI / shared environments while letting real users
# bring their own budgeted OpenAI account.
_user_openai_key = (os.environ.get("OPENAI_API_KEY") or "").strip()
_emergent_key = (os.environ.get("EMERGENT_LLM_KEY") or "").strip()
EMERGENT_LLM_KEY: str | None = _user_openai_key or _emergent_key or None
SUPABASE_URL: str = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY: str = os.environ.get("SUPABASE_KEY", "")

# ---- Validation guard rails (P1) ----
# Upper guard for monto. We allow up to 1e15 (one quadrillion) so a COP
# user can enter values in the billions (very common for real-estate
# budgets, accumulated yearly spend, etc.) without ever hitting this
# ceiling. This is still safely below JavaScript's Number.MAX_SAFE_INTEGER
# (2**53 ≈ 9.007e15) so the frontend doesn't lose precision either.
# Anything past this is almost certainly a hallucination or a fat-finger.
MAX_MONTO_VALUE: float = 1_000_000_000_000_000.0  # 1e15

# Acceptable date window for any persisted expense.
MIN_FECHA: str = "2000-01-01"
# +2 days of slack for UTC-12 / UTC+14 timezone edge cases.
MAX_FECHA_OFFSET_DAYS: int = 2

# Currencies that do NOT use decimal cents. Drives the "X.YYY rescue"
# heuristic in `_normalize_monto`.
NON_DECIMAL_CURRENCIES: set[str] = {
    "COP", "JPY", "KRW", "CLP", "ISK", "VND", "PYG",
}

# ---- Logger ----
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("gastos")
