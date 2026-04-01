import json
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.deps import CurrentUser
from app.models import ModerationItem, VideoAsset
from app.schemas import ModerationDecision, ModerationOut

router = APIRouter(prefix="/moderation", tags=["moderation"])


def _threats(raw: str) -> list[str]:
    try:
        data = json.loads(raw or "[]")
        return data if isinstance(data, list) else []
    except json.JSONDecodeError:
        return []


def item_to_out(item: ModerationItem, video: VideoAsset) -> ModerationOut:
    return ModerationOut(
        id=item.id,
        video_id=item.video_id,
        status=item.status,
        reviewer_notes=item.reviewer_notes,
        decision=item.decision,
        filename=video.filename,
        threat_score=video.threat_score,
        threats=_threats(video.threats),
        summary=video.summary,
        created_at=item.created_at,
    )


@router.get("/queue", response_model=list[ModerationOut])
async def moderation_queue(
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    result = await db.execute(
        select(ModerationItem)
        .join(VideoAsset, ModerationItem.video_id == VideoAsset.id)
        .where(
            VideoAsset.owner_id == user.id,
            ModerationItem.status == "pending",
        )
        .options(selectinload(ModerationItem.video))
        .order_by(ModerationItem.created_at.asc())
    )
    items = result.scalars().unique().all()
    out: list[ModerationOut] = []
    for item in items:
        v = item.video
        if v:
            out.append(item_to_out(item, v))
    return out


@router.post("/{item_id}/decision", response_model=ModerationOut)
async def decide(
    item_id: int,
    body: ModerationDecision,
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    result = await db.execute(
        select(ModerationItem)
        .where(ModerationItem.id == item_id)
        .options(selectinload(ModerationItem.video))
    )
    item = result.scalar_one_or_none()
    if not item or not item.video or item.video.owner_id != user.id:
        raise HTTPException(404, "Not found")
    item.status = "resolved"
    item.decision = body.decision
    item.reviewer_notes = body.reviewer_notes
    item.resolved_at = datetime.now(timezone.utc)
    if body.decision == "approve":
        item.video.needs_review = False
    elif body.decision == "reject":
        item.video.alert_sent = True
    await db.commit()
    await db.refresh(item)
    return item_to_out(item, item.video)
