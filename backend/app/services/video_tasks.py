import asyncio
import json
import logging
import random
import traceback
from datetime import datetime, timezone

from sqlalchemy import select

from app.database import SessionLocal
from app.models import LiveStream, ModerationItem, User, VideoAsset
from app.services.activity import bump_hourly
from app.services.frame_signals import extract_video_for_analysis
from app.services.groq_client import analyze_with_groq
from app.services.live_stream_capture import grab_live_sample
from app.services.threat_policy import (
    compute_user_alert,
    media_preview_withheld,
    policy_dict_from_user,
)

logger = logging.getLogger(__name__)

# One lock per video so duplicate schedulers (BackgroundTasks + create_task) never
# run two full pipelines for the same id.
_processing_locks: dict[int, asyncio.Lock] = {}


def _lock_for(video_id: int) -> asyncio.Lock:
    lock = _processing_locks.get(video_id)
    if lock is None:
        lock = asyncio.Lock()
        _processing_locks[video_id] = lock
    return lock


# Strong ref until the task finishes (bare create_task can be GC'd in edge cases).
_pending_video_tasks: set[asyncio.Task] = set()


def schedule_process_video_asset(video_id: int) -> None:
    task = asyncio.create_task(process_video_asset(video_id))
    _pending_video_tasks.add(task)
    task.add_done_callback(_pending_video_tasks.discard)


def _threats_json(threats: list[str]) -> str:
    return json.dumps(threats)


async def process_video_asset(video_id: int) -> None:
    lock = _lock_for(video_id)
    async with lock:
        await _process_video_asset_locked(video_id)


async def _process_video_asset_locked(video_id: int) -> None:
    try:
        logger.info("Video analysis starting id=%s", video_id)
        async with SessionLocal() as db:
            result = await db.execute(select(VideoAsset).where(VideoAsset.id == video_id))
            video = result.scalar_one_or_none()
            if not video:
                logger.warning("Video analysis: id=%s not found", video_id)
                return
            if video.status == "completed":
                logger.info("Video analysis skip id=%s (already completed)", video_id)
                return
            stored_path = video.stored_path
            owner_id = video.owner_id
            video.status = "processing"
            await db.commit()
        logger.info("Video id=%s status=processing, running OpenCV sampling…", video_id)

        async with SessionLocal() as db:
            ur = await db.execute(select(User).where(User.id == owner_id))
            owner = ur.scalar_one_or_none()
        policy = policy_dict_from_user(owner)

        bundle = await asyncio.to_thread(
            extract_video_for_analysis, stored_path, 5
        )
        signals = bundle["signals"]
        frames_b64 = bundle.get("frame_jpegs_b64") or []
        keyframes = bundle.get("detection_keyframes") or []
        logger.info(
            "Video id=%s frames sampled=%s, calling Groq (vision=%s images)…",
            video_id,
            signals.get("frames_sampled"),
            min(len(frames_b64), 5),
        )

        analysis = await asyncio.to_thread(
            analyze_with_groq, signals, "uploaded_video", frames_b64, policy
        )

        async with SessionLocal() as db:
            result = await db.execute(select(VideoAsset).where(VideoAsset.id == video_id))
            video = result.scalar_one_or_none()
            if not video:
                return

            threats_list = analysis.get("threats") or []
            if not isinstance(threats_list, list):
                threats_list = []
            threats_list = [t for t in threats_list if isinstance(t, str)]
            matched = analysis.get("matched_focus_keywords") or []
            if not isinstance(matched, list):
                matched = []

            video.detections_json = json.dumps(keyframes, default=str)
            video.threat_score = float(analysis.get("threat_score", 0))
            video.threats = _threats_json(threats_list)
            video.summary = str(analysis.get("summary", ""))[:2000]
            video.needs_review = bool(analysis.get("needs_human_review", False))
            video.processed_at = datetime.now(timezone.utc)
            video.status = "completed"
            video.media_withheld = media_preview_withheld(threats_list)
            alert = compute_user_alert(
                video.threat_score,
                threats_list,
                matched,
                owner,
            )
            if alert:
                video.alert_sent = True
            if video.threat_score < 35 and not video.needs_review:
                video.auto_resolved = True

            if video.needs_review:
                db.add(ModerationItem(video_id=video.id, status="pending"))

            await bump_hourly(
                db,
                videos=1,
                threats=1 if threats_list else 0,
                alerts=1 if alert else 0,
            )
            await db.commit()
            logger.info("Processed video %s score=%s", video_id, video.threat_score)
    except Exception as e:
        logger.exception("process_video_asset failed for id=%s: %s", video_id, e)
        try:
            async with SessionLocal() as db:
                result = await db.execute(
                    select(VideoAsset).where(VideoAsset.id == video_id)
                )
                video = result.scalar_one_or_none()
                if video:
                    video.status = "failed"
                    video.summary = (
                        f"Processing error: {e!s}"[:1800]
                        + "\n"
                        + traceback.format_exc()[-1500:]
                    )
                    video.processed_at = datetime.now(timezone.utc)
                    await db.commit()
        except Exception as inner:
            logger.exception("Could not persist failed status: %s", inner)


async def simulate_live_tick(stream_id: int) -> None:
    async with SessionLocal() as db:
        result = await db.execute(select(LiveStream).where(LiveStream.id == stream_id))
        stream = result.scalar_one_or_none()
        if not stream or not stream.active:
            return

        r_owner = await db.execute(select(User).where(User.id == stream.owner_id))
        owner = r_owner.scalar_one_or_none()
        policy = policy_dict_from_user(owner)

        bundle = await asyncio.to_thread(
            grab_live_sample, stream.source_url, stream.name
        )
        signals = bundle["signals"]
        frames_b64 = bundle.get("frame_jpegs_b64") or []

        if signals.get("frames_sampled", 0) < 1:
            err = signals.get("capture_error", "unknown")
            signals = {
                "motion_index": random.uniform(0, 0.12),
                "edge_density": random.uniform(0.05, 0.2),
                "red_channel_ratio": random.uniform(0.25, 0.45),
                "live_stream": stream.name,
                "source_url_hint": stream.source_url[:80],
                "capture_error": err,
                "frames_sampled": 0,
            }
            analysis = await asyncio.to_thread(
                analyze_with_groq, signals, "live_stream", None, policy
            )
            summary = analysis["summary"]
            if err:
                summary = f"{summary} [Live: no frame — {err}; check URL, firewall, Docker network.]"
            stream.last_frame_summary = summary[:2000]
        else:
            analysis = await asyncio.to_thread(
                analyze_with_groq, signals, "live_stream", frames_b64, policy
            )
            stream.last_frame_summary = analysis["summary"]

        threats_list = analysis.get("threats") or []
        if not isinstance(threats_list, list):
            threats_list = []
        threats_list = [t for t in threats_list if isinstance(t, str)]
        matched = analysis.get("matched_focus_keywords") or []
        if not isinstance(matched, list):
            matched = []

        stream.threat_score = analysis["threat_score"]
        stream.threats = _threats_json(threats_list)
        stream.last_event_at = datetime.now(timezone.utc)

        alert_live = compute_user_alert(
            float(analysis["threat_score"]),
            threats_list,
            matched,
            owner,
        )
        if analysis["threat_score"] >= 55 or threats_list:
            await bump_hourly(
                db,
                videos=0,
                threats=1,
                alerts=1 if alert_live else 0,
            )

        await db.commit()
