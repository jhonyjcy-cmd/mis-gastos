"""Pydantic request/response schemas.

Kept in a dedicated module so they can be imported into any route
without dragging the server's transitive deps along.
"""
from typing import Optional

from pydantic import BaseModel, Field


# ---- Gastos ----
class Gasto(BaseModel):
    id: Optional[int] = None
    monto: float
    comercio: str
    categoria: str
    fecha: str  # YYYY-MM-DD


class ManualGastoCreate(BaseModel):
    """Body for `POST /api/gastos` — manual entry (no AI).

    `monto` is enforced as a non-negative FLOAT so it carries decimal
    cents (12.50, 88.03, …) end-to-end. Supabase's `gastos.monto`
    column is numeric/float — round-trips exactly.
    """
    monto: float = Field(..., ge=0, description="Non-negative decimal amount")
    comercio: str = Field(..., min_length=1, max_length=200)
    categoria: str = Field(..., min_length=1, max_length=80)
    fecha: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    wallet_id: str
    currency: str = Field(..., pattern=r"^[A-Z]{3}$")


class UpdateGastoRequest(BaseModel):
    created_at: str
    monto: Optional[float] = None
    comercio: Optional[str] = None
    categoria: Optional[str] = None
    fecha: Optional[str] = None


class DeleteGastoRequest(BaseModel):
    # Prefer `id` (Supabase primary key). `created_at` is kept as a
    # fallback for older clients.
    id: Optional[int] = None
    created_at: Optional[str] = None


# ---- Budget ----
class BudgetUpdate(BaseModel):
    monthly_budget: float


# ---- AI ----
class ProcessReceiptRequest(BaseModel):
    image_base64: str
    lang: Optional[str] = "es"
    wallet_id: Optional[str] = None
    currency: Optional[str] = None


class ProcessTextRequest(BaseModel):
    """Voice / typed expense flow."""
    text: str
    lang: Optional[str] = "es"
    wallet_id: Optional[str] = None
    currency: Optional[str] = None


class ParseSmsRequest(BaseModel):
    """Bank-notification simulator."""
    sms_text: str
    lang: Optional[str] = "es"
    wallet_id: Optional[str] = None
    currency: Optional[str] = None


# ---- Wallets ----
class WalletCreate(BaseModel):
    """Payload to create a new wallet manually OR auto-create when the
    user picks a region whose currency has no wallet yet."""
    name: str
    currency: str
    is_default: Optional[bool] = False


class WalletUpdate(BaseModel):
    name: Optional[str] = None
    is_default: Optional[bool] = None
    color: Optional[str] = None
    icon: Optional[str] = None
