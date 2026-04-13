"""Decode a browser webcam JPEG (base64) and run the same Groq vision path as live."""

from __future__ import annotations

import base64
import re
from typing import Any

import cv2
import numpy as np

from app.models import User
from app.services.frame_signals import _frame_to_jpeg_b64
from app.services.groq_client import analyze_with_groq
from app.services.threat_policy import compute_user_alert, media_preview_withheld


def analyze_browser_image_base64(
    image_b64: str,
    label: str,
    user_policy: dict[str, Any] | None,
    owner: User | None,
) -> dict[str, Any]:
    raw = (image_b64 or "").strip()
    if raw.startswith("data:"):
        raw = raw.split(",", 1)[-1]
    raw = re.sub(r"\s+", "", raw)
    buf = base64.b64decode(raw, validate=False)
    if not buf:
        raise ValueError("empty_image")
    arr = np.frombuffer(buf, dtype=np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if frame is None or frame.size == 0:
        raise ValueError("invalid_image")

    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    edge = cv2.Canny(gray, 50, 150)
    edge_density = float(np.mean(edge) / 255.0)
    _b, g, r = cv2.split(frame)
    red_channel_ratio = float(np.mean(r) / 255.0)
    enc = _frame_to_jpeg_b64(frame, 640, 82)
    jpegs = [enc] if enc else []
    signals = {
        "frames_sampled": 1,
        "motion_index": 0.0,
        "edge_density": edge_density,
        "red_channel_ratio": red_channel_ratio,
        "browser_webcam": (label or "this_device")[:200],
    }
    out = analyze_with_groq(
        signals,
        "browser_webcam",
        jpegs if jpegs else None,
        user_policy,
    )
    out = dict(out)
    score = float(out.get("threat_score", 0))
    threats = list(out.get("threats") or [])
    matched = list(out.get("matched_focus_keywords") or [])
    out["user_alert_triggered"] = compute_user_alert(score, threats, matched, owner)
    out["media_withheld"] = media_preview_withheld(threats)
    return out
