import asyncio
import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import CurrentUser
from app.models import LiveStream, User
from app.schemas import BrowserAnalyzeBody, BrowserCameraAnalysisOut, StreamCreate, StreamOut
from app.services.browser_frame import analyze_browser_image_base64
from app.services.threat_policy import policy_dict_from_user

router = APIRouter(prefix="/streams", tags=["streams"])


def _threats(raw: str) -> list[str]:
    try:
        data = json.loads(raw or "[]")
        return data if isinstance(data, list) else []
    except json.JSONDecodeError:
        return []


def stream_to_out(s: LiveStream) -> StreamOut:
    return StreamOut(
        id=s.id,
        name=s.name,
        source_url=s.source_url,
        active=s.active,
        threat_score=s.threat_score,
        threats=_threats(s.threats),
        last_frame_summary=s.last_frame_summary,
        last_event_at=s.last_event_at,
        created_at=s.created_at,
    )


@router.post("", response_model=StreamOut)
async def create_stream(
    body: StreamCreate,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    stream = LiveStream(
        owner_id=user.id,
        name=body.name,
        source_url=body.source_url,
        active=True,
    )
    db.add(stream)
    await db.commit()
    await db.refresh(stream)
    return stream_to_out(stream)


@router.post("/browser-analyze", response_model=BrowserCameraAnalysisOut)
async def analyze_browser_webcam_frame(
    body: BrowserAnalyzeBody,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    """Analyze one JPEG frame from the user's browser camera (getUserMedia)."""
    r = await db.execute(select(User).where(User.id == user.id))
    u = r.scalar_one_or_none()
    if not u:
        raise HTTPException(404, "User not found")
    policy = policy_dict_from_user(u)
    try:
        out = await asyncio.to_thread(
            analyze_browser_image_base64,
            body.image_base64,
            body.label,
            policy,
            u,
        )
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return BrowserCameraAnalysisOut(
        threat_score=float(out.get("threat_score", 0)),
        threats=list(out.get("threats") or []),
        summary=str(out.get("summary", "")),
        needs_human_review=bool(out.get("needs_human_review", False)),
        user_alert_triggered=bool(out.get("user_alert_triggered", False)),
        matched_focus_keywords=list(out.get("matched_focus_keywords") or []),
        media_withheld=bool(out.get("media_withheld", False)),
    )


@router.get("", response_model=list[StreamOut])
async def list_streams(
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    result = await db.execute(
        select(LiveStream)
        .where(LiveStream.owner_id == user.id)
        .order_by(LiveStream.created_at.desc())
    )
    return [stream_to_out(s) for s in result.scalars().all()]


@router.get("/{stream_id}", response_model=StreamOut)
async def get_stream(
    stream_id: int,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    result = await db.execute(
        select(LiveStream).where(
            LiveStream.id == stream_id, LiveStream.owner_id == user.id
        )
    )
    s = result.scalar_one_or_none()
    if not s:
        raise HTTPException(404, "Not found")
    return stream_to_out(s)


@router.patch("/{stream_id}/toggle", response_model=StreamOut)
async def toggle_stream(
    stream_id: int,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    result = await db.execute(
        select(LiveStream).where(
            LiveStream.id == stream_id, LiveStream.owner_id == user.id
        )
    )
    s = result.scalar_one_or_none()
    if not s:
        raise HTTPException(404, "Not found")
    s.active = not s.active
    await db.commit()
    await db.refresh(s)
    return stream_to_out(s)
