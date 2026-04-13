from collections.abc import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings

_engine_kwargs: dict = {"echo": False}
if "sqlite" in settings.database_url:
    # Reduce "database is locked" under concurrent upload + background tasks
    _engine_kwargs["connect_args"] = {"timeout": 60.0}

engine = create_async_engine(settings.database_url, **_engine_kwargs)
SessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with SessionLocal() as session:
        yield session


async def init_db() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        if "sqlite" in settings.database_url:
            await conn.execute(text("PRAGMA journal_mode=WAL"))
            await conn.execute(text("PRAGMA synchronous=NORMAL"))
            await conn.execute(text("PRAGMA busy_timeout=60000"))

    if "sqlite" not in settings.database_url:
        return

    _alters = [
        "ALTER TABLE video_assets ADD COLUMN detections_json TEXT DEFAULT '[]'",
        "ALTER TABLE video_assets ADD COLUMN media_withheld INTEGER DEFAULT 0",
        "ALTER TABLE users ADD COLUMN threat_focus_json TEXT DEFAULT '[]'",
        "ALTER TABLE users ADD COLUMN threat_ignore_json TEXT DEFAULT '[]'",
        "ALTER TABLE users ADD COLUMN threat_alert_threshold REAL DEFAULT 60.0",
    ]
    try:
        async with engine.connect() as conn:
            for stmt in _alters:
                try:
                    await conn.execute(text(stmt))
                    await conn.commit()
                except Exception:
                    await conn.rollback()
    except Exception:
        pass
