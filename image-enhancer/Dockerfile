FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=5180 \
    ENHANCER_ENGINE=auto \
    MODEL_DIR=/app/models \
    TILE_SIZE=256 \
    TILE_PAD=10 \
    MAX_INPUT_SIDE=1600

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libgomp1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && pip cache purge

COPY app.py engine.py download_models.py ./
COPY public ./public

# 构建时可通过 .env 传 HF_ENDPOINT（国内镜像）/ SKIP_REALESRGAN=1
# HF_ENDPOINT 为空时不要设置该环境变量，否则 huggingface_hub 会解析到空地址
ARG HF_ENDPOINT=""
ARG SKIP_REALESRGAN=0
ARG GITHUB_RAW_BASE=""
# 模型下载失败只告警，不阻断镜像构建；运行时自动回退到 OpenCV EDSR/FSRCNN
RUN if [ -n "${HF_ENDPOINT}" ]; then \
      HF_ENDPOINT="${HF_ENDPOINT}" SKIP_REALESRGAN="${SKIP_REALESRGAN}" GITHUB_RAW_BASE="${GITHUB_RAW_BASE}" python download_models.py; \
    else \
      SKIP_REALESRGAN="${SKIP_REALESRGAN}" GITHUB_RAW_BASE="${GITHUB_RAW_BASE}" python download_models.py; \
    fi

EXPOSE 5180

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD ["python", "-c", "import os,sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:'+os.getenv('PORT','5180')+'/api/health',timeout=5).status==200 else 1)"]

CMD ["python", "app.py"]
