import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ActivityHourly, VideoAsset


def hour_bucket(dt: datetime | None = None) -> datetime:
    dt = dt or datetime.now(timezone.utc)
    return dt.replace(minute=0, second=0, microsecond=0)


async def bump_hourly(
    db: AsyncSession,
    *,
    videos: int = 0,
    threats: int = 0,
    alerts: int = 0,
) -> None:
    hb = hour_bucket()
    result = await db.execute(
        select(ActivityHourly).where(ActivityHourly.hour_bucket == hb)
    )
    row = result.scalar_one_or_none()
    if row:
        row.videos_processed += videos
        row.threats_detected += threats
        row.alerts_sent += alerts
    else:
        db.add(
            ActivityHourly(
                hour_bucket=hb,
                videos_processed=videos,
                threats_detected=threats,
                alerts_sent=alerts,
            )
        )


def _has_threats(raw: str) -> bool:
    try:
        data = json.loads(raw or "[]")
        return isinstance(data, list) and len(data) > 0
    except json.JSONDecodeError:
        return False


async def rollup_for_user(db: AsyncSession, user_id: int) -> dict:
    q = await db.execute(
        select(func.count()).select_from(VideoAsset).where(VideoAsset.owner_id == user_id)
    )
    total_videos = q.scalar() or 0
    q2 = await db.execute(
        select(func.count())
        .select_from(VideoAsset)
        .where(VideoAsset.owner_id == user_id, VideoAsset.alert_sent.is_(True))
    )
    alerts = q2.scalar() or 0
    q3 = await db.execute(
        select(func.count())
        .select_from(VideoAsset)
        .where(VideoAsset.owner_id == user_id, VideoAsset.auto_resolved.is_(True))
    )
    auto_res = q3.scalar() or 0
    q4 = await db.execute(
        select(func.avg(VideoAsset.threat_score)).where(VideoAsset.owner_id == user_id)
    )
    avg_threat = float(q4.scalar() or 0)
    return {
        "videos_processed": total_videos,
        "active_alerts": alerts,
        "auto_resolved": auto_res,
        "avg_threat_score": round(avg_threat, 2),
    }


async def user_last_24h_activity(db: AsyncSession, user_id: int) -> list[dict]:
    now = datetime.now(timezone.utc)
    start = hour_bucket(now - timedelta(hours=23))
    result = await db.execute(
        select(VideoAsset).where(
            VideoAsset.owner_id == user_id,
            VideoAsset.processed_at.isnot(None),
            VideoAsset.processed_at >= start,
        )
    )
    rows = result.scalars().all()
    by_hour: dict[datetime, list[VideoAsset]] = {}
    for v in rows:
        if v.processed_at is None:
            continue
        hb = hour_bucket(v.processed_at)
        by_hour.setdefault(hb, []).append(v)

    points: list[dict] = []
    for i in range(24):
        t = start + timedelta(hours=i)
        bucket_videos = by_hour.get(t, [])
        threats_n = sum(1 for x in bucket_videos if _has_threats(x.threats))
        alerts_n = sum(1 for x in bucket_videos if x.alert_sent)
        points.append(
            {
                "hour": t.strftime("%H:00"),
                "videos_processed": len(bucket_videos),
                "threats_detected": threats_n,
                "alerts_sent": alerts_n,
            }
        )
    return points
