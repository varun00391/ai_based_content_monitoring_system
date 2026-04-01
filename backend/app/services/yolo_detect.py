"""
YOLOv8 object detection for bounding boxes on sampled video frames.
Falls back to no boxes if ultralytics/torch is unavailable or inference fails.
"""

from __future__ import annotations

import logging
import os
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)

_model = None
# Higher = fewer false boxes (COCO is not a safety model; low conf = noisy).
_cm = os.environ.get("YOLO_CONF_MIN", "0.45").strip()
_CONF_MIN = float(_cm) if _cm else 0.45
_MAX_PER_FRAME = 25

# COCO classes that are sometimes policy-relevant when the LLM flags certain threats.
_WEAPONISH_LABELS = frozenset(
    {"knife", "scissors", "baseball bat", "bottle", "wine glass", "cup"}
)


def _get_model():
    global _model
    if _model is not None:
        return _model
    try:
        from ultralytics import YOLO
    except ImportError as e:
        logger.warning("YOLO disabled (ultralytics not installed): %s", e)
        return None
    weights = (os.environ.get("YOLO_WEIGHTS", "yolov8n.pt") or "yolov8n.pt").strip() or "yolov8n.pt"
    try:
        _model = YOLO(weights)
    except Exception as e:
        logger.warning("YOLO model load failed: %s", e)
        return None
    return _model


def detect_boxes_on_frame(frame_bgr: np.ndarray) -> list[dict[str, Any]]:
    """Return normalized xyxy boxes (0–1) + label + conf."""
    model = _get_model()
    if model is None or frame_bgr is None or frame_bgr.size == 0:
        return []
    h, w = frame_bgr.shape[:2]
    if w < 2 or h < 2:
        return []
    try:
        results = model(frame_bgr, verbose=False, conf=_CONF_MIN)
        r = results[0]
        out: list[dict[str, Any]] = []
        if r.boxes is None or len(r.boxes) == 0:
            return []
        names = getattr(model, "names", None) or {}
        for i, b in enumerate(r.boxes):
            if i >= _MAX_PER_FRAME:
                break
            xyxy = b.xyxy[0].cpu().numpy().tolist()
            cls_id = int(b.cls[0])
            conf = float(b.conf[0])
            label = names[cls_id] if isinstance(names, dict) and cls_id in names else str(cls_id)
            x1, y1, x2, y2 = xyxy
            out.append(
                {
                    "label": label,
                    "conf": round(conf, 3),
                    "xn1": max(0.0, min(1.0, x1 / w)),
                    "yn1": max(0.0, min(1.0, y1 / h)),
                    "xn2": max(0.0, min(1.0, x2 / w)),
                    "yn2": max(0.0, min(1.0, y2 / h)),
                    "highlight": conf >= max(_CONF_MIN, 0.5),
                }
            )
        return out
    except Exception as e:
        logger.warning("YOLO inference failed: %s", e)
        return []


def tag_boxes_for_threats(
    keyframes: list[dict[str, Any]],
    threat_labels: list[str],
    threat_score: float,
) -> list[dict[str, Any]]:
    """Align highlights with COCO labels only when threat tags plausibly match.

    Avoid highlighting every object when threat_score is high — COCO does not know
    "unsafe"; that rule caused false red boxes on chairs, phones, etc.
    """
    tl = {t.lower() for t in threat_labels}
    person_relevant = bool(
        tl & {"violence", "unsafe_behaviour", "harassment", "adult_content", "privacy_violation"}
    )
    vehicle_relevant = bool(tl & {"unsafe_behaviour", "violence", "privacy_violation"})
    weapons_relevant = "weapons" in tl
    substance_relevant = "substance_abuse" in tl

    out: list[dict[str, Any]] = []
    for kf in keyframes:
        boxes_out = []
        for b in kf.get("boxes") or []:
            bb = dict(b)
            lab = str(bb.get("label", "")).lower()
            conf = float(bb.get("conf", 0))
            hl = bool(bb.get("highlight"))
            if person_relevant and lab == "person" and conf >= 0.5:
                hl = True
            if vehicle_relevant and lab in ("car", "truck", "bus", "motorcycle") and conf >= 0.55:
                hl = True
            if weapons_relevant and lab in _WEAPONISH_LABELS and conf >= 0.45:
                hl = True
            if substance_relevant and lab == "bottle" and conf >= 0.5:
                hl = True
            bb["highlight"] = hl
            boxes_out.append(bb)
        out.append({**kf, "boxes": boxes_out})
    return out
