import json
from typing import Annotated

from collections import Counter

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import CurrentUser
from app.models import LiveStream, VideoAsset
from app.schemas import (
    ActivityPoint,
    AnalyticsInsights,
    DashboardBundle,
    DashboardStats,
    RiskBucket,
)
from app.services.activity import rollup_for_user, user_last_24h_activity

router = APIRouter(prefix="/analytics", tags=["analytics"])


def _threats(raw: str) -> list[str]:
    try:
        data = json.loads(raw or "[]")
        return data if isinstance(data, list) else []
    except json.JSONDecodeError:
        return []


@router.get("/dashboard", response_model=DashboardBundle)
async def dashboard(
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    counts = await rollup_for_user(db, user.id)
    result = await db.execute(
        select(VideoAsset).where(VideoAsset.owner_id == user.id)
    )
    videos = result.scalars().all()

    buckets = [
        ("0-25", 0),
        ("26-50", 0),
        ("51-75", 0),
        ("76-100", 0),
    ]
    for v in videos:
        s = v.threat_score
        if s <= 25:
            buckets[0] = (buckets[0][0], buckets[0][1] + 1)
        elif s <= 50:
            buckets[1] = (buckets[1][0], buckets[1][1] + 1)
        elif s <= 75:
            buckets[2] = (buckets[2][0], buckets[2][1] + 1)
        else:
            buckets[3] = (buckets[3][0], buckets[3][1] + 1)

    risk_distribution = [RiskBucket(label=a, count=b) for a, b in buckets]

    act = await user_last_24h_activity(db, user.id)
    activity_24h = [
        ActivityPoint(
            hour=p["hour"],
            videos_processed=p["videos_processed"],
            threats_detected=p["threats_detected"],
            alerts_sent=p["alerts_sent"],
        )
        for p in act
    ]

    v_recent = sorted(videos, key=lambda x: x.created_at, reverse=True)[:8]
    s_result = await db.execute(
        select(LiveStream)
        .where(LiveStream.owner_id == user.id, LiveStream.active.is_(True))
        .order_by(LiveStream.id.desc())
    )
    streams = s_result.scalars().all()

    live_feed: list[dict] = []
    for v in v_recent:
        live_feed.append(
            {
                "type": "video",
                "id": v.id,
                "name": v.filename,
                "threat_score": v.threat_score,
                "threats": _threats(v.threats),
                "status": v.status,
            }
        )
    for s in streams[:8]:
        live_feed.append(
            {
                "type": "stream",
                "id": s.id,
                "name": s.name,
                "threat_score": s.threat_score,
                "threats": _threats(s.threats),
                "status": "live" if s.active else "paused",
            }
        )

    return DashboardBundle(
        stats=DashboardStats(
            videos_processed=counts["videos_processed"],
            active_alerts=counts["active_alerts"],
            auto_resolved=counts["auto_resolved"],
            avg_threat_score=counts["avg_threat_score"],
        ),
        risk_distribution=risk_distribution,
        activity_24h=activity_24h,
        live_feed=live_feed,
    )


@router.get("/insights", response_model=AnalyticsInsights)
async def analytics_insights(
    user: CurrentUser,
    db: Annotated[AsyncSession, Depends(get_db)],
):
    result = await db.execute(
        select(VideoAsset).where(VideoAsset.owner_id == user.id)
    )
    videos = result.scalars().all()
    tc: Counter[str] = Counter()
    completed = 0
    pending = 0
    score_sum = 0.0
    for v in videos:
        if v.status == "completed":
            completed += 1
            score_sum += float(v.threat_score or 0)
        if v.status in ("pending", "processing"):
            pending += 1
        for t in _threats(v.threats):
            tc[str(t)] += 1
    avg = round(score_sum / completed, 2) if completed else 0.0
    return AnalyticsInsights(
        videos_total=len(videos),
        videos_completed=completed,
        videos_pending=pending,
        threat_label_counts=dict(tc),
        avg_threat_score_completed=avg,
        alerts_triggered=sum(1 for v in videos if v.alert_sent),
        auto_resolved_count=sum(1 for v in videos if v.auto_resolved),
        needs_review_count=sum(1 for v in videos if v.needs_review),
    )
