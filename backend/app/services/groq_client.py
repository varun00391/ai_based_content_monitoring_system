import json
import logging
import re

import httpx
from groq import Groq

from app.core.config import settings
from app.services.threat_policy import (
    CANONICAL_THREAT_KEYS,
    extended_allowed_threat_keys,
    policy_threat_tag,
)

logger = logging.getLogger(__name__)

THREAT_CATEGORIES = CANONICAL_THREAT_KEYS

_CANON_STR = ", ".join(CANONICAL_THREAT_KEYS)

SYSTEM_PROMPT = f"""You are an enterprise video content safety analyst.
You may receive still frames sampled from a video (in order) plus numeric pipeline signals as JSON in the user message.
Assess visible content for policy risk. Respond with ONLY valid JSON (no markdown):
{{
  "threat_score": <float 0-100>,
  "threats": [<subset of allowed_threat_keys in the user JSON — includes canonical keys plus any policy:* tags listed there>],
  "matched_focus_keywords": [<exact keyword strings from user_policy.focus_rules[].keyword for which there is clear visible evidence; empty array if none>],
  "summary": "<one short sentence>",
  "needs_human_review": <boolean, true if borderline 35-65 or conflicting signals>
}}
Canonical threat keys (use when they fit): {_CANON_STR}.
Rules: (1) Only assign threats you can justify from visible evidence in the frames or clear context; do not guess.
(2) Benign everyday scenes (offices, sports, cooking knives, toy props, news footage) should score low unless clearly harmful.
(3) Use "needs_human_review": true when uncertain; prefer lower scores over false alarms.
(4) Quantify threat_score higher when evidence aligns with user_policy.focus_rules (elevate when those topics are clearly visible).
(5) If user_policy is present: populate matched_focus_keywords for each focus rule keyword you can clearly see; add the matching policy:* tag from allowed_threat_keys to "threats" when that topic is present (same tag strings as in the JSON). Treat ignore_items as lower priority unless harm is explicit.
If no images are provided, rely on the JSON signals and context only."""


def _parse_json_loose(text: str) -> dict:
    text = text.strip()
    m = re.search(r"\{[\s\S]*\}", text)
    if m:
        text = m.group(0)
    return json.loads(text)


def _fallback_from_signals(signals: dict) -> dict:
    base = float(signals.get("motion_index", 0)) * 15 + float(
        signals.get("edge_density", 0)
    ) * 25
    score = min(100.0, max(0.0, base + float(signals.get("red_channel_ratio", 0)) * 30))
    threats: list[str] = []
    if score > 70:
        threats = ["violence", "unsafe_behaviour"]
    elif score > 45:
        threats = ["unsafe_behaviour"]
    elif score > 25:
        threats = []
    return {
        "threat_score": round(score, 2),
        "threats": threats,
        "matched_focus_keywords": [],
        "summary": "Heuristic frame analysis without LLM confirmation.",
        "needs_human_review": 35 <= score <= 65,
    }


def _normalize_matched_focus(
    matched: list,
    user_policy: dict | None,
) -> list[str]:
    if not user_policy or not matched:
        return []
    rules = user_policy.get("focus_rules") or []
    allowed_kw: dict[str, str] = {}
    for r in rules:
        if isinstance(r, dict) and r.get("keyword"):
            k = str(r["keyword"]).strip()
            if k:
                allowed_kw[k.lower()] = k
    out: list[str] = []
    for m in matched:
        if not isinstance(m, str):
            continue
        s = m.strip()
        if not s:
            continue
        canon = allowed_kw.get(s.lower())
        if canon and canon not in out:
            out.append(canon)
    return out


def _merge_policy_into_threats(
    threats: list[str],
    matched_ok: list[str],
    user_policy: dict | None,
) -> list[str]:
    out = [t for t in threats if isinstance(t, str)]
    if user_policy and matched_ok:
        for kw in matched_ok:
            tag = policy_threat_tag(kw)
            if tag not in out:
                out.append(tag)
    # de-dupe preserve order
    seen: set[str] = set()
    deduped: list[str] = []
    for t in out:
        if t not in seen:
            seen.add(t)
            deduped.append(t)
    return deduped


def analyze_with_groq(
    signals: dict,
    context_label: str = "uploaded_video",
    frame_jpegs_b64: list[str] | None = None,
    user_policy: dict | None = None,
) -> dict:
    """
    Call Groq chat completions. When frame_jpegs_b64 is set, sends multimodal
    content (Llama 4 Scout vision). Otherwise text-only JSON context.
    """
    if not settings.groq_api_key:
        return _fallback_from_signals(signals)

    allowed = extended_allowed_threat_keys(user_policy)
    payload: dict = {
        "context": context_label,
        "pipeline_signals": signals,
        "allowed_threat_keys": allowed,
        "instruction": "Return a single JSON object as specified in the system message.",
    }
    if user_policy:
        payload["user_policy"] = user_policy
    text_block = json.dumps(payload)

    images = [x for x in (frame_jpegs_b64 or []) if x][:5]
    if images:
        user_message: dict = {
            "role": "user",
            "content": [{"type": "text", "text": text_block}]
            + [
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:image/jpeg;base64,{b64}"},
                }
                for b64 in images
            ],
        }
    else:
        user_message = {"role": "user", "content": text_block}

    client = Groq(
        api_key=settings.groq_api_key,
        timeout=httpx.Timeout(connect=30.0, read=240.0, write=120.0, pool=60.0),
    )
    base_kwargs = dict(
        model=settings.groq_model,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            user_message,
        ],
        temperature=0.2,
        max_tokens=900,
    )

    def _run(with_json_mode: bool) -> str:
        kwargs = {**base_kwargs}
        if with_json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        completion = client.chat.completions.create(**kwargs)
        return completion.choices[0].message.content or "{}"

    try:
        raw = _run(with_json_mode=True)
    except Exception as e1:
        logger.warning("Groq json_object mode failed, retrying without: %s", e1)
        try:
            raw = _run(with_json_mode=False)
        except Exception as e2:
            logger.warning("Groq analysis failed: %s", e2)
            out = _fallback_from_signals(signals)
            out["summary"] = out["summary"] + " (LLM unavailable)"
            return out

    try:
        data = _parse_json_loose(raw)
        score = float(data.get("threat_score", 0))
        score = max(0.0, min(100.0, score))
        threats = data.get("threats") or []
        if not isinstance(threats, list):
            threats = []
        matched_raw = data.get("matched_focus_keywords") or []
        if not isinstance(matched_raw, list):
            matched_raw = []
        matched_ok = _normalize_matched_focus(matched_raw, user_policy)
        threats = _merge_policy_into_threats(threats, matched_ok, user_policy)
        allowed_set = set(extended_allowed_threat_keys(user_policy))
        threats = [t for t in threats if t in allowed_set]
        return {
            "threat_score": score,
            "threats": threats,
            "matched_focus_keywords": matched_ok,
            "summary": str(data.get("summary", ""))[:2000],
            "needs_human_review": bool(data.get("needs_human_review", False)),
        }
    except Exception as e:
        logger.warning("Groq response parse failed: %s", e)
        out = _fallback_from_signals(signals)
        out["summary"] = out["summary"] + " (LLM parse error)"
        return out
