import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import CurrentUser
from app.models import User
from app.schemas import FocusRule, ThreatPolicyOut, ThreatPolicyUpdate
from app.services.threat_policy import load_focus_rules, load_ignore_items

router = APIRouter(prefix="/threat-policy", tags=["threat-policy"])

_MAX_ITEM_LEN = 200


def _sanitize_ignore(items: list[str]) -> list[str]:
    out: list[str] = []
    for x in items[:50]:
        s = str(x).strip()[:_MAX_ITEM_LEN]
        if s:
            out.append(s)
    return out


def _sanitize_rules(rules: list[FocusRule]) -> list[dict]:
    ta = TypeAdapter(list[FocusRule])
    parsed = ta.validate_python(rules[:30])
    out: list[dict] = []
    for r in parsed:
        kw = r.keyword.strip()[:200]
        if not kw:
            continue
        thr = max(0.0, min(100.0, float(r.alert_threshold)))
        out.append({"keyword": kw, "alert_threshold": thr})
    return out


@router.get("", response_model=ThreatPolicyOut)
async def get_threat_policy(
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    r = await db.execute(select(User).where(User.id == user.id))
    u = r.scalar_one_or_none()
    if not u:
        raise HTTPException(404, "User not found")
    rules_raw = load_focus_rules(u)
    rules = [FocusRule(keyword=x["keyword"], alert_threshold=x["alert_threshold"]) for x in rules_raw]
    ignore = load_ignore_items(u)
    thr = float(getattr(u, "threat_alert_threshold", 60.0) or 60.0)
    thr = max(0.0, min(100.0, thr))
    return ThreatPolicyOut(
        focus_rules=rules,
        ignore_items=ignore[:50],
        default_alert_threshold=thr,
    )


@router.put("", response_model=ThreatPolicyOut)
async def update_threat_policy(
    body: ThreatPolicyUpdate,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    r = await db.execute(select(User).where(User.id == user.id))
    u = r.scalar_one_or_none()
    if not u:
        raise HTTPException(404, "User not found")
    rules = _sanitize_rules(list(body.focus_rules))
    ignore = _sanitize_ignore(list(body.ignore_items))
    thr = max(0.0, min(100.0, float(body.default_alert_threshold)))
    u.threat_focus_json = json.dumps(rules)
    u.threat_ignore_json = json.dumps(ignore)
    u.threat_alert_threshold = thr
    await db.commit()
    await db.refresh(u)
    rules_out = [FocusRule(keyword=x["keyword"], alert_threshold=x["alert_threshold"]) for x in rules]
    return ThreatPolicyOut(
        focus_rules=rules_out,
        ignore_items=ignore,
        default_alert_threshold=thr,
    )
