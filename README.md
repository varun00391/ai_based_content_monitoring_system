# Sentinel — AI video intelligence & content moderation

Enterprise-style platform for monitoring **uploaded video** and **live RTSP/IP (or USB) streams**. The stack samples frames with **OpenCV**, optionally draws **YOLOv8** boxes (COCO), runs **Groq** multimodal threat reasoning (violence, weapons, unsafe behaviour, adult content, harassment, and related categories), assigns a **0–100 threat score**, raises **alerts**, and routes **borderline** items to a **human moderation** queue.

## Features

- **FastAPI** backend with JWT auth, **SQLite async** (WAL + busy timeout for uploads vs background work), configurable **CORS**
- **Dashboard / analytics**: `GET /api/analytics/dashboard`, `GET /api/analytics/insights` — KPIs, risk bands, 24h activity, recent videos + live rows
- **Upload**: large file–friendly (chunked write, nginx `client_max_body_size` in Docker); analysis scheduled with **BackgroundTasks** + retained **asyncio** task so work survives flaky HTTP responses
- **YOLOv8** (optional) bounding boxes on sampled frames — `YOLO_CONF_MIN` / `YOLO_WEIGHTS` tunable; scoring works without YOLO
- **React + Vite + Tailwind**: landing, auth, app shell (**Dashboard**, **Upload**, **Live**, **Moderation**, **Analytics**)
- **Live**: register feeds by **name + URL** (`rtsp://`, `http(s)://`, `rtmp://`) or **webcam index** (`0`) / **`/dev/video0`**; backend **opens the stream**, samples ~every **12s**, sends frames to **Groq vision** when capture succeeds
- **Docker**: backend + frontend images, **docker-compose**, nginx reverse proxy (`/api` → backend), persisted volume for DB and uploads
- **Groq**: set `GROQ_API_KEY` for real LLM/vision; without it, **heuristic** scoring from OpenCV signals still runs end-to-end

## Quick start (local)

### Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export GROQ_API_KEY="your-key"   # optional but recommended
export PYTHONPATH=.
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

API base: `http://localhost:8000/api` — try `GET /api/health`.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev server proxies `/api` to `http://127.0.0.1:8000` (large uploads: long timeout in `vite.config.js`).

### First use

1. **Register** → **Dashboard**.
2. **Upload** a short video (MP4/WebM/MOV/AVI/MKV); processing runs in the background (refresh **Upload** or **Dashboard** to watch status).
3. **Live** → add a **stream URL** the API host can reach (see **Live cameras** below); keep the feed **active**.
4. **Moderation** / **Analytics** as needed.

## Docker Compose

From the repository root:

```bash
cp .env.example .env   # add GROQ_API_KEY, SECRET_KEY, etc.
docker compose up --build
```

- **UI**: [http://localhost:8080](http://localhost:8080)
- **API**: same origin, `/api/...` (nginx → backend)
- **Persistence**: volume `sentinel_data` → SQLite and uploads under `/data`

**Backend image** installs **CPU PyTorch**, **ultralytics**, **OpenCV headless**, and **ffmpeg**; after install it **re-applies** `opencv-python-headless` so `import cv2` is reliable (see `backend/Dockerfile`).

Optional overrides (see `docker-compose.yml` and `.env.example`):

- `SECRET_KEY`, `GROQ_MODEL`, `CORS_ORIGINS`
- `YOLO_CONF_MIN`, `YOLO_WEIGHTS`
- `LIVE_STREAM_ALLOWED_SCHEMES`, `OPENCV_FFMPEG_CAPTURE_OPTIONS` (e.g. RTSP over TCP)

## Live cameras (RTSP, IP, USB)

The **Live** page stores a `source_url` per feed. The **backend** opens it with **OpenCV + FFmpeg** (not the browser).

| Setup | `source_url` example | Notes |
| ----- | -------------------- | ----- |
| IP camera / NVR | `rtsp://user:pass@192.168.1.50:554/...` | Host/container must reach the camera IP. |
| HTTP / MJPEG | `http://192.168.1.50/mjpg/video.mjpg` | Handy for tests; some browsers can show MJPEG. |
| RTMP | `rtmp://…` | Allowed if scheme is in `LIVE_STREAM_ALLOWED_SCHEMES`. |
| USB webcam (same machine as API) | `0` or `1` | Device index. |
| USB on Linux (Docker) | `/dev/video0` | Add `devices: [/dev/video0:/dev/video0]` to the backend service. |

**RTSP in Docker:** `docker-compose` sets `OPENCV_FFMPEG_CAPTURE_OPTIONS=rtsp_transport;tcp` by default (often more stable than UDP).

**Security:** The server **fetches** whatever URL you save — use trusted URLs only. Restrict schemes with `LIVE_STREAM_ALLOWED_SCHEMES`.

**Preview:** Most browsers cannot play **RTSP** without transcoding (HLS/WebRTC). The UI still shows **score + summary** from server-side analysis; use **VLC** (or similar) with the same URL to view video.

## Environment variables (backend)

| Variable | Description |
| -------- | ----------- |
| `SECRET_KEY` | JWT signing secret (required in production) |
| `DATABASE_URL` | Default `sqlite+aiosqlite:///./data/sentinel.db` |
| `UPLOAD_DIR` | Video storage directory |
| `GROQ_API_KEY` | Groq API key |
| `GROQ_MODEL` | Model id (default multimodal Scout on Groq) |
| `CORS_ORIGINS` | Comma-separated browser origins for the API |
| `YOLO_CONF_MIN` | Min YOLO confidence (default `0.45`; higher → fewer boxes) |
| `YOLO_WEIGHTS` | Ultralytics weights path or hub id (default `yolov8n.pt`) |
| `LIVE_STREAM_ALLOWED_SCHEMES` | Allowed schemes for live URLs (default `rtsp,http,https,rtmp`) |
| `OPENCV_FFMPEG_CAPTURE_OPTIONS` | OpenCV/FFmpeg options (e.g. `rtsp_transport;tcp`) |

Copy `.env.example` to `.env` for Docker Compose variable substitution.

## Project layout

```
backend/          FastAPI, Groq client, OpenCV, YOLO, live capture, video tasks
frontend/         React SPA, Tailwind, Recharts
docker-compose.yml
ARCHITECTURE.md   System design and data flow
```

## Security notes

Reference implementation only. For production: strong `SECRET_KEY`, HTTPS, managed DB, object storage, rate limits, audit logs, RBAC. Do not expose arbitrary stream URLs to untrusted users without SSRF controls and network policy.

## Licence

Demo / educational use. Align policies and models with your jurisdiction and safety requirements.
