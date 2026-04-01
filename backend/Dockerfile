FROM python:3.12-slim-bookworm

WORKDIR /app

# OpenCV headless + PyTorch/ultralytics runtime bits on Debian slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libglib2.0-0 \
    libgomp1 \
    libsm6 \
    libxext6 \
    libxrender1 \
    && rm -rf /var/lib/apt/lists/*

# CPU-only PyTorch first so ultralytics does not pull a CUDA wheel (smaller, reliable in Docker)
RUN pip install --no-cache-dir \
    torch torchvision \
    --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
# ultralytics may pull opencv-python; uninstalling it removes the shared `cv2` package.
# opencv-python-headless must be installed (or reinstalled) after that so `import cv2` works.
RUN pip install --no-cache-dir -r requirements.txt \
    && (pip uninstall -y opencv-python 2>/dev/null || true) \
    && pip install --no-cache-dir --force-reinstall --no-deps "opencv-python-headless==4.10.0.84" \
    && python -c "import cv2; print('cv2 OK', cv2.__version__)"

COPY app ./app

# Explicit OpenCV (cv2) install after all other deps — same as build log / avoids missing cv2
# if opencv-python was uninstalled earlier. --no-deps keeps numpy within requirements.txt bounds.
RUN pip install --no-cache-dir --no-deps "opencv-python-headless==4.10.0.84" \
    && python -c "import cv2; print('OpenCV (cv2) ready:', cv2.__version__)"

ENV PYTHONPATH=/app
ENV PYTHONUNBUFFERED=1

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
