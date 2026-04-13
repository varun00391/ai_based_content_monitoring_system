import json
import logging
import os
import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.database import get_db
from app.deps import CurrentUser
from app.models import VideoAsset
from app.schemas import VideoOut

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/videos", tags=["videos"])

os.makedirs(settings.upload_dir, exist_ok=True)

_MEDIA_TYPES: dict[str, str] = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".avi": "video/x-msvideo",
    ".mkv": "video/x-matroska",
}


def _parse_threats(raw: str) -> list[str]:
    try:
        data = json.loads(raw or "[]")
        return data if isinstance(data, list) else []
    except json.JSONDecodeError:
        return []


def _parse_detections(raw: str | None) -> list[dict]:
    try:
        data = json.loads(raw or "[]")
        if not isinstance(data, list):
            return []
        return [x for x in data if isinstance(x, dict)]
    except json.JSONDecodeError:
        return []


def video_to_out(v: VideoAsset) -> VideoOut:
    dj = getattr(v, "detections_json", None) or "[]"
    return VideoOut(
        id=v.id,
        filename=v.filename,
        status=v.status,
        threat_score=v.threat_score,
        threats=_parse_threats(v.threats),
        summary=v.summary,
        needs_review=v.needs_review,
        auto_resolved=v.auto_resolved,
        alert_sent=v.alert_sent,
        media_withheld=bool(getattr(v, "media_withheld", False)),
        created_at=v.created_at,
        processed_at=v.processed_at,
        detections=_parse_detections(dj),
    )


@router.post("/upload", response_model=VideoOut)
async def upload_video(
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
):
    if not file.filename:
        raise HTTPException(400, "Filename required")
    ext = os.path.splitext(file.filename)[1].lower() or ".mp4"
    if ext not in {".mp4", ".webm", ".mov", ".avi", ".mkv"}:
        raise HTTPException(400, "Unsupported video format")
    uid = uuid.uuid4().hex
    safe_name = f"{user.id}_{uid}{ext}"
    path = os.path.join(settings.upload_dir, safe_name)

    try:
        chunk_size = 1024 * 1024
        with open(path, "wb") as out:
            while True:
                chunk = await file.read(chunk_size)
                if not chunk:
                    break
                out.write(chunk)
    except OSError as e:
        logger.exception("Could not write upload to %s", path)
        raise HTTPException(500, f"Could not save file: {e}") from e

    try:
        safe_filename = (file.filename or "video").replace("\x00", "")[:500]
        asset = VideoAsset(
            owner_id=user.id,
            filename=safe_filename,
            stored_path=path,
            status="pending",
        )
        db.add(asset)
        await db.commit()
        await db.refresh(asset)
    except Exception as e:
        logger.exception("DB error during video upload")
        try:
            os.remove(path)
        except OSError:
            pass
        raise HTTPException(500, "Could not record upload; try again.") from e

    # BackgroundTasks: runs after the response is sent (reliable with ASGI).
    # schedule_process_video_asset: strong ref to Task so work still runs if the client
    # disconnects or a proxy errors before the response completes.
    from app.services.video_tasks import process_video_asset, schedule_process_video_asset

    background_tasks.add_task(process_video_asset, asset.id)
    schedule_process_video_asset(asset.id)
    # Let FastAPI serialize VideoOut (jsonable_encoder). Raw JSONResponse(content=dict)
    # uses stdlib json.dumps and can raise on edge types → uncaught 500 in ASGI.
    return video_to_out(asset)


@router.get("", response_model=list[VideoOut])
async def list_videos(
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    result = await db.execute(
        select(VideoAsset)
        .where(VideoAsset.owner_id == user.id)
        .order_by(VideoAsset.created_at.desc())
    )
    return [video_to_out(v) for v in result.scalars().all()]


@router.get("/{video_id}/media")
async def get_video_media(
    video_id: int,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    """Stream the uploaded file for in-browser playback (auth: same as API)."""
    result = await db.execute(
        select(VideoAsset).where(
            VideoAsset.id == video_id, VideoAsset.owner_id == user.id
        )
    )
    v = result.scalar_one_or_none()
    if not v:
        raise HTTPException(404, "Not found")
    if bool(getattr(v, "media_withheld", False)):
        raise HTTPException(
            403,
            "This media is withheld because automated screening flagged content.",
        )
    if not os.path.isfile(v.stored_path):
        raise HTTPException(404, "File missing on disk")
    ext = os.path.splitext(v.stored_path)[1].lower()
    media = _MEDIA_TYPES.get(ext, "application/octet-stream")
    return FileResponse(
        v.stored_path,
        media_type=media,
        filename=v.filename,
    )


@router.get("/{video_id}", response_model=VideoOut)
async def get_video(
    video_id: int,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    result = await db.execute(
        select(VideoAsset).where(
            VideoAsset.id == video_id, VideoAsset.owner_id == user.id
        )
    )
    v = result.scalar_one_or_none()
    if not v:
        raise HTTPException(404, "Not found")
    return video_to_out(v)
