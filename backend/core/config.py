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
EMERGENT_LLM_KEY: str | None = os.environ.get("EMERGENT_LLM_KEY")
SUPABASE_URL: str = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY: str = os.environ.get("SUPABASE_KEY", "")

# ---- Validation guard rails (P1) ----
# Upper guard for monto. Anything past 1e9 in any currency is almost
# certainly an LLM hallucination or a fat-fingered manual entry.
MAX_MONTO_VALUE: float = 1_000_000_000.0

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
