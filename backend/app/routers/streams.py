import json
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import CurrentUser
from app.models import LiveStream
from app.schemas import StreamCreate, StreamOut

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
