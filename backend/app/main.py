import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

import starlette.formparsers as starlette_formparsers
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.database import init_db
from app.routers import analytics, auth, moderation, policy, streams, videos

# Large video uploads: bigger in-memory buffer before spooling; wider non-file part cap.
starlette_formparsers.MultiPartParser.max_file_size = 32 * 1024 * 1024
starlette_formparsers.MultiPartParser.max_part_size = 16 * 1024 * 1024

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

live_task: asyncio.Task | None = None


async def _live_loop() -> None:
    from app.services.video_tasks import simulate_live_tick

    while True:
        try:
            from app.database import SessionLocal
            from sqlalchemy import select

            from app.models import LiveStream

            async with SessionLocal() as db:
                result = await db.execute(
                    select(LiveStream.id).where(LiveStream.active.is_(True))
                )
                ids = [r[0] for r in result.all()]
            for sid in ids:
                await simulate_live_tick(sid)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            logger.exception("Live loop error: %s", e)
        await asyncio.sleep(12)


@asynccontextmanager
async def lifespan(app: FastAPI):
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    db_path = settings.database_url.replace("sqlite+aiosqlite:///", "")
    if db_path.startswith("./"):
        db_path = db_path[2:]
    Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    await init_db()
    global live_task
    live_task = asyncio.create_task(_live_loop())
    yield
    if live_task:
        live_task.cancel()
        try:
            await live_task
        except asyncio.CancelledError:
            pass


app = FastAPI(title=settings.app_name, lifespan=lifespan)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api")
app.include_router(videos.router, prefix="/api")
app.include_router(streams.router, prefix="/api")
app.include_router(moderation.router, prefix="/api")
app.include_router(analytics.router, prefix="/api")
app.include_router(policy.router, prefix="/api")


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": settings.app_name}
