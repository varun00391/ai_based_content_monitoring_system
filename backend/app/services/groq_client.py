import json
import logging
import re

import httpx
from groq import Groq

from app.core.config import settings

logger = logging.getLogger(__name__)

THREAT_CATEGORIES = [
    "violence",
    "weapons",
    "unsafe_behaviour",
    "adult_content",
    "harassment",
    "self_harm",
    "substance_abuse",
    "privacy_violation",
]

SYSTEM_PROMPT = """You are an enterprise video content safety analyst.
You may receive still frames sampled from a video (in order) plus numeric pipeline signals as JSON in the user message.
Assess visible content for policy risk. Respond with ONLY valid JSON (no markdown):
{
  "threat_score": <float 0-100>,
  "threats": [<subset of: violence, weapons, unsafe_behaviour, adult_content, harassment, self_harm, substance_abuse, privacy_violation>],
  "summary": "<one short sentence>",
  "needs_human_review": <boolean, true if borderline 35-65 or conflicting signals>
}
Rules: (1) Only assign threats you can justify from visible evidence in the frames or clear context; do not guess.
(2) Benign everyday scenes (offices, sports, cooking knives, toy props, news footage) should score low unless clearly harmful.
(3) Use "needs_human_review": true when uncertain; prefer lower scores over false alarms.
(4) Quantify threat_score higher only when multiple categories clearly align with evidence.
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
        "summary": "Heuristic frame analysis without LLM confirmation.",
        "needs_human_review": 35 <= score <= 65,
    }


def analyze_with_groq(
    signals: dict,
    context_label: str = "uploaded_video",
    frame_jpegs_b64: list[str] | None = None,
) -> dict:
    """
    Call Groq chat completions. When frame_jpegs_b64 is set, sends multimodal
    content (Llama 4 Scout vision). Otherwise text-only JSON context.
    """
    if not settings.groq_api_key:
        return _fallback_from_signals(signals)

    text_block = json.dumps(
        {
            "context": context_label,
            "pipeline_signals": signals,
            "allowed_threat_keys": THREAT_CATEGORIES,
            "instruction": "Return a single JSON object as specified in the system message.",
        }
    )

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

    # Vision payloads are large; without an explicit timeout the HTTP client can hang
    # indefinitely and the video stays "processing" forever.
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
        max_tokens=768,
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
        threats = [t for t in threats if t in THREAT_CATEGORIES]
        return {
            "threat_score": score,
            "threats": threats,
            "summary": str(data.get("summary", ""))[:2000],
            "needs_human_review": bool(data.get("needs_human_review", False)),
        }
    except Exception as e:
        logger.warning("Groq response parse failed: %s", e)
        out = _fallback_from_signals(signals)
        out["summary"] = out["summary"] + " (LLM parse error)"
        return out
