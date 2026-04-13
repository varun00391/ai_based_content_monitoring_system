"""Per-user threat rules: focus keywords with per-rule thresholds, ignore list, Groq payload helpers."""

from __future__ import annotations

import json
import re
from typing import Any

from app.models import User

DEFAULT_ALERT_THRESHOLD = 60.0

CANONICAL_THREAT_KEYS = [
    "violence",
    "weapons",
    "unsafe_behaviour",
    "adult_content",
    "harassment",
    "self_harm",
    "substance_abuse",
    "privacy_violation",
]


def policy_threat_tag(keyword: str) -> str:
    s = (keyword or "").strip().lower()
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")[:80]
    if not s:
        s = "custom"
    return f"policy:{s}"


def load_focus_rules(user: User | None) -> list[dict[str, Any]]:
    """[{keyword, alert_threshold}, ...] from threat_focus_json (supports legacy list of strings)."""
    if user is None:
        return []
    default_thr = float(getattr(user, "threat_alert_threshold", DEFAULT_ALERT_THRESHOLD) or DEFAULT_ALERT_THRESHOLD)
    default_thr = max(0.0, min(100.0, default_thr))
    raw = getattr(user, "threat_focus_json", None) or "[]"
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return []
    if not isinstance(data, list) or not data:
        return []
    out: list[dict[str, Any]] = []
    if isinstance(data[0], str):
        for s in data[:30]:
            if isinstance(s, str) and s.strip():
                out.append(
                    {
                        "keyword": s.strip()[:200],
                        "alert_threshold": default_thr,
                    }
                )
        return out
    for item in data[:30]:
        if not isinstance(item, dict):
            continue
        kw = str(item.get("keyword", "")).strip()[:200]
        if not kw:
            continue
        try:
            thr = float(item.get("alert_threshold", default_thr))
        except (TypeError, ValueError):
            thr = default_thr
        thr = max(0.0, min(100.0, thr))
        out.append({"keyword": kw, "alert_threshold": thr})
    return out


def load_ignore_items(user: User | None) -> list[str]:
    if user is None:
        return []
    raw = getattr(user, "threat_ignore_json", None) or "[]"
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            return [str(x).strip() for x in data if str(x).strip()][:50]
    except json.JSONDecodeError:
        pass
    return []


def policy_dict_from_user(user: User | None) -> dict[str, Any] | None:
    if user is None:
        return None
    rules = load_focus_rules(user)
    ignore = load_ignore_items(user)
    default_thr = float(getattr(user, "threat_alert_threshold", DEFAULT_ALERT_THRESHOLD) or DEFAULT_ALERT_THRESHOLD)
    default_thr = max(0.0, min(100.0, default_thr))
    if not rules and not ignore and abs(default_thr - DEFAULT_ALERT_THRESHOLD) < 0.01:
        return None
    return {
        "focus_rules": [{"keyword": r["keyword"], "alert_threshold": r["alert_threshold"]} for r in rules],
        "ignore_items": ignore,
        "default_alert_threshold": default_thr,
    }


def user_alert_threshold(user: User | None) -> float:
    if user is None:
        return DEFAULT_ALERT_THRESHOLD
    t = float(getattr(user, "threat_alert_threshold", DEFAULT_ALERT_THRESHOLD) or DEFAULT_ALERT_THRESHOLD)
    return max(0.0, min(100.0, t))


def extended_allowed_threat_keys(user_policy: dict[str, Any] | None) -> list[str]:
    keys = list(CANONICAL_THREAT_KEYS)
    if not user_policy:
        return keys
    for r in user_policy.get("focus_rules") or []:
        if isinstance(r, dict) and r.get("keyword"):
            tag = policy_threat_tag(str(r["keyword"]))
            if tag not in keys:
                keys.append(tag)
    return keys


def compute_user_alert(
    score: float,
    threats: list[str],
    matched_focus_keywords: list[str],
    user: User | None,
) -> bool:
    """True if global score line or any per-focus rule fires."""
    gthr = user_alert_threshold(user)
    if score >= gthr:
        return True
    rules = load_focus_rules(user)
    if not rules:
        return False
    kw_thr = {r["keyword"].strip().lower(): float(r["alert_threshold"]) for r in rules}
    threat_set = set(threats)
    for m in matched_focus_keywords:
        if not isinstance(m, str):
            continue
        ml = m.strip().lower()
        if ml in kw_thr and score >= kw_thr[ml]:
            return True
    for r in rules:
        tag = policy_threat_tag(r["keyword"])
        if tag in threat_set and score >= float(r["alert_threshold"]):
            return True
    return False


def media_preview_withheld(threats: list[str]) -> bool:
    """Hide raw pixels when any threat label (canonical or policy:*) is present."""
    return bool(threats)
