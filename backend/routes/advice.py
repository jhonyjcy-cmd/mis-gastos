"""Predictive AI advisor endpoint (`GET /api/advice`).

Sends a compact spending summary to GPT-4o-mini and returns 1-3 short,
warm sentences in the user's language. Always returns 200 with the
deterministic metrics block even when the LLM call fails so the
dashboard stays useful offline / under rate-limits.
"""
import calendar
from collections import defaultdict
from datetime import datetime, timezone

from emergentintegrations.llm.chat import LlmChat, UserMessage
from fastapi import APIRouter

from core.config import EMERGENT_LLM_KEY, logger
from core.db import db
from core.i18n import LANG_FULL_NAME
from core.supabase import list_gastos

router = APIRouter()


@router.get("/advice")
async def get_advice(lang: str = "es"):
    rows = await list_gastos()
    now = datetime.now(timezone.utc)
    month_prefix = now.strftime("%Y-%m")
    month_rows = [r for r in rows if str(r.get("fecha", "")).startswith(month_prefix)]

    spent = 0.0
    cat_sums: dict = defaultdict(float)
    for r in month_rows:
        try:
            v = float(r.get("monto", 0) or 0)
            spent += v
            cat_sums[str(r.get("categoria", "Others"))] += v
        except Exception:
            pass

    budget_doc = await db.settings.find_one({"_id": "budget"}, {"_id": 0})
    budget = float(budget_doc.get("monthly_budget", 500.0)) if budget_doc else 500.0

    day = now.day
    days_in_month = calendar.monthrange(now.year, now.month)[1]
    days_remaining = max(days_in_month - day, 0)
    pace = (spent / day * days_in_month) if day > 0 else spent
    top_cats = sorted(cat_sums.items(), key=lambda x: -x[1])[:3]

    metrics = {
        "spent": round(spent, 2),
        "budget": round(budget, 2),
        "pace": round(pace, 2),
        "day_of_month": day,
        "days_in_month": days_in_month,
        "days_remaining": days_remaining,
        "transactions": len(month_rows),
        "top_categories": [{"name": c, "total": round(v, 2)} for c, v in top_cats],
    }

    if not EMERGENT_LLM_KEY or not month_rows:
        return {"advice": "", **metrics}

    lang_name = LANG_FULL_NAME.get((lang or "es").lower(), "Spanish")
    system_prompt = (
        f"You are a friendly personal-finance coach. Respond in {lang_name} "
        f"ONLY, with 1 to 3 short sentences (max 320 characters total). "
        f"Project linearly from the current pace and tell the user if they "
        f"will end the month over- or under-budget, by how many days or "
        f"by what amount. Mention the dominant spending category by name. "
        f"Close with ONE concrete, actionable suggestion. Start with a "
        f"single fitting emoji. No markdown, no headings, no lists — plain "
        f"sentences only."
    )
    user_summary = (
        f"Month so far: spent={spent:.2f}, budget={budget:.2f}. "
        f"Day {day} of {days_in_month}. Days remaining: {days_remaining}. "
        f"Projected month-end at current pace: {pace:.2f}. "
        f"Transactions: {len(month_rows)}. "
        f"Top categories: {', '.join(f'{c}={v:.0f}' for c, v in top_cats) or 'none'}."
    )

    try:
        session_id = f"advice-{now.timestamp()}"
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=session_id,
            system_message=system_prompt,
        ).with_model("openai", "gpt-4o-mini")
        raw = await chat.send_message(UserMessage(text=user_summary))
        advice = str(raw).strip().strip('"').strip("`")
    except Exception as e:
        logger.error(f"advice LLM error: {e}")
        advice = ""

    return {"advice": advice, **metrics}
