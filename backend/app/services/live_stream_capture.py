"""
Grab one (or two) frames from a live source for the periodic live-stream worker.

Supports:
  - RTSP: rtsp://user:pass@host:554/path
  - HTTP / HTTPS: MJPEG or other streams OpenCV+FFmpeg can open
  - RTMP: rtmp://...
  - Local webcam index: "0", "1", ... (host must expose the device)
  - V4L2 path (Linux): /dev/video0

The backend must be able to reach the URL (same LAN, VPN, or Docker network).
"""

from __future__ import annotations

import logging
import os
from urllib.parse import urlparse

import cv2
import numpy as np

from app.services.frame_signals import _frame_to_jpeg_b64
from app.services.yolo_detect import detect_boxes_on_frame

logger = logging.getLogger(__name__)


def _allowed_schemes() -> set[str]:
    raw = os.environ.get("LIVE_STREAM_ALLOWED_SCHEMES", "rtsp,http,https,rtmp")
    return {s.strip().lower() for s in raw.split(",") if s.strip()}


def _open_capture(source_url: str) -> cv2.VideoCapture:
    u = source_url.strip()
    if u.isdigit():
        return cv2.VideoCapture(int(u))
    if u.startswith("/dev/video"):
        return cv2.VideoCapture(u)
    scheme = urlparse(u).scheme.lower()
    if scheme in _allowed_schemes():
        return cv2.VideoCapture(u)
    return cv2.VideoCapture()  # closed


def _failure(reason: str, name_hint: str = "") -> dict:
    return {
        "signals": {
            "frames_sampled": 0,
            "motion_index": 0.0,
            "edge_density": 0.0,
            "red_channel_ratio": 0.0,
            "capture_error": reason,
            "live_stream": name_hint,
        },
        "frame_jpegs_b64": [],
        "detection_keyframes": [],
    }


def grab_live_sample(source_url: str, stream_name: str = "") -> dict:
    """
    Read up to two consecutive frames for motion + one JPEG + optional YOLO boxes.
    Returns the same top-level keys as extract_video_for_analysis.
    """
    u = (source_url or "").strip()
    if not u:
        return _failure("empty_url", stream_name)

    if not u.isdigit() and not u.startswith("/dev/video"):
        scheme = urlparse(u).scheme.lower()
        if scheme and scheme not in _allowed_schemes():
            return _failure(f"scheme_not_allowed:{scheme}", stream_name)

    cap = None
    try:
        cap = _open_capture(u)
        if not cap.isOpened():
            logger.warning("Live capture could not open: %s", u[:120])
            return _failure("not_opened", stream_name)

        ok1, f1 = cap.read()
        ok2, f2 = cap.read()
        frame = None
        motion = 0.0
        if ok2 and f2 is not None and f2.size > 0:
            frame = f2
            if ok1 and f1 is not None and f1.size > 0 and f1.shape == f2.shape:
                g1 = cv2.cvtColor(f1, cv2.COLOR_BGR2GRAY)
                g2 = cv2.cvtColor(f2, cv2.COLOR_BGR2GRAY)
                motion = float(np.mean(cv2.absdiff(g1, g2)) / 255.0)
        elif ok1 and f1 is not None and f1.size > 0:
            frame = f1

        if frame is None:
            logger.warning("Live capture read failed: %s", u[:120])
            return _failure("read_failed", stream_name)

        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        edge = cv2.Canny(gray, 50, 150)
        edge_density = float(np.mean(edge) / 255.0)
        _b, g, r = cv2.split(frame)
        red_channel_ratio = float(np.mean(r) / 255.0)

        jpeg = _frame_to_jpeg_b64(frame, max_side=640, jpeg_quality=82)
        jpegs = [jpeg] if jpeg else []

        try:
            boxes = detect_boxes_on_frame(frame)
        except Exception:
            boxes = []

        signals = {
            "frames_sampled": 1,
            "motion_index": motion,
            "edge_density": edge_density,
            "red_channel_ratio": red_channel_ratio,
            "live_stream": stream_name,
            "source_url_hint": u[:120],
        }
        return {
            "signals": signals,
            "frame_jpegs_b64": jpegs,
            "detection_keyframes": [
                {"time_sec": 0.0, "frame_index": 0, "boxes": boxes}
            ],
        }
    except Exception as e:
        logger.warning("Live capture error for %s: %s", u[:80], e)
        return _failure(f"exception:{e!s}"[:80], stream_name)
    finally:
        if cap is not None:
            try:
                cap.release()
            except Exception:
                pass
