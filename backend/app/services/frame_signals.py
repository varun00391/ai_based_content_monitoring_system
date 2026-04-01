import base64
import json
import os
from pathlib import Path

import cv2
import numpy as np

from app.services.yolo_detect import detect_boxes_on_frame

# Groq: max 5 images; base64 payload per image should stay under ~4MB.
_MAX_B64_CHARS = 3_500_000


def _frame_to_jpeg_b64(
    frame_bgr: np.ndarray,
    max_side: int,
    jpeg_quality: int,
) -> str:
    h, w = frame_bgr.shape[:2]
    scale = min(max_side / max(h, w), 1.0)
    if scale < 1.0:
        frame_bgr = cv2.resize(
            frame_bgr,
            (int(w * scale), int(h * scale)),
            interpolation=cv2.INTER_AREA,
        )
    q = jpeg_quality
    while q >= 35:
        ok, buf = cv2.imencode(
            ".jpg", frame_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), q]
        )
        if not ok:
            return ""
        b64 = base64.b64encode(buf.tobytes()).decode("ascii")
        if len(b64) <= _MAX_B64_CHARS:
            return b64
        q -= 12
    ok, buf = cv2.imencode(
        ".jpg", frame_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 35]
    )
    if not ok:
        return ""
    return base64.b64encode(buf.tobytes()).decode("ascii")


def extract_video_for_analysis(
    path: str,
    max_frames: int = 5,
    max_side: int = 640,
    jpeg_quality: int = 82,
) -> dict:
    """
    Sample frames: signals + JPEG base64 for Groq + YOLO keyframes with boxes.
    """
    empty_signals = {
        "frames_sampled": 0,
        "motion_index": 0.0,
        "edge_density": 0.0,
        "red_channel_ratio": 0.0,
        "filename": Path(path).name if path else "",
        "error": "file_missing",
    }
    if not path or not os.path.isfile(path):
        return {
            "signals": empty_signals,
            "frame_jpegs_b64": [],
            "detection_keyframes": [],
        }

    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        empty_signals["error"] = "open_failed"
        return {
            "signals": empty_signals,
            "frame_jpegs_b64": [],
            "detection_keyframes": [],
        }

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0) or 25.0
    nframes = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0) or 1

    motions: list[float] = []
    edges: list[float] = []
    reds: list[float] = []
    jpegs: list[str] = []
    detection_keyframes: list[dict] = []
    prev_gray = None
    count = 0
    total = nframes
    step = max(1, total // max_frames)

    idx = 0
    while count < max_frames:
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, frame = cap.read()
        if not ok:
            break
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        edge = cv2.Canny(gray, 50, 150)
        edges.append(float(np.mean(edge) / 255.0))
        b, g, r = cv2.split(frame)
        reds.append(float(np.mean(r) / 255.0))
        if prev_gray is not None:
            diff = cv2.absdiff(gray, prev_gray)
            motions.append(float(np.mean(diff) / 255.0))
        prev_gray = gray

        enc = _frame_to_jpeg_b64(frame, max_side, jpeg_quality)
        if enc:
            jpegs.append(enc)

        time_sec = float(idx / fps) if fps > 0 else float(count)
        try:
            boxes = detect_boxes_on_frame(frame)
        except Exception:
            boxes = []
        detection_keyframes.append(
            {
                "time_sec": round(time_sec, 3),
                "frame_index": count,
                "boxes": boxes,
            }
        )

        count += 1
        idx += step

    cap.release()

    signals = {
        "frames_sampled": count,
        "motion_index": float(np.mean(motions)) if motions else 0.0,
        "edge_density": float(np.mean(edges)) if edges else 0.0,
        "red_channel_ratio": float(np.mean(reds)) if reds else 0.0,
        "filename": Path(path).name,
    }
    return {
        "signals": signals,
        "frame_jpegs_b64": jpegs[:max_frames],
        "detection_keyframes": detection_keyframes,
    }


def extract_signals_from_video(path: str, max_frames: int = 5) -> dict:
    """Backward-compatible: signals only (no base64 stills)."""
    return extract_video_for_analysis(path, max_frames)["signals"]


def signals_to_json(signals: dict) -> str:
    return json.dumps(signals)
