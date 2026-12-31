# One image, one service: the FastAPI backend and the built console are served
# from the same origin, so the browser calls `/api/v1` on its own host. That
# removes CORS and the second host entirely. Built for Render's free Docker
# web service (512 MB RAM, custom domain, WebSocket), but any container host
# works.

# --- console -------------------------------------------------------------
FROM oven/bun:1 AS console
WORKDIR /console
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY index.html vite.config.ts tsconfig.json wrangler.jsonc ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
# Relative base: the console calls the API on whatever host serves it.
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
# wrangler.jsonc must be present: without it the Cloudflare plugin builds a
# single-environment bundle into dist/ instead of dist/client/.
RUN bun run build && test -f dist/client/index.html

# --- API -----------------------------------------------------------------
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1
WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY sentinel ./sentinel
COPY scripts ./scripts
# Models, replay file, snapshot, seeded SQLite registry and processed parquet
# come from `python -m sentinel.pipelines.build`, which takes about 2 minutes on
# a laptop but stalls on the free Render builder. The archive is attached to a
# GitHub release and unpacked here. After model or data changes, rebuild it:
#   python -m sentinel.pipelines.build
#   tar czf sentinel-artifacts.tar.gz artifacts/models artifacts/meta \
#       artifacts/replay.parquet artifacts/snapshot.json artifacts/sentinel.db \
#       data/processed/cmapss.parquet data/processed/ai4i.parquet
# and upload it to the artifacts-v1 release.
ARG ARTIFACTS_URL=https://github.com/rox-rohit/Sentinel/releases/download/artifacts-v1/sentinel-artifacts.tar.gz?v=2
RUN mkdir -p data/raw data/processed artifacts \
    && python -c "import tarfile, urllib.request; urllib.request.urlretrieve('${ARTIFACTS_URL}', '/tmp/artifacts.tgz'); tarfile.open('/tmp/artifacts.tgz').extractall('/app')" \
    && rm /tmp/artifacts.tgz \
    && test -f artifacts/snapshot.json && test -f data/processed/cmapss.parquet

COPY --from=console /console/dist/client ./dist/client
ENV SENTINEL_CONSOLE_DIR=/app/dist/client

# Render sets PORT (10000); local `docker run -p 8000:8000` falls back to 8000.
EXPOSE 8000
CMD ["bash", "-c", "exec python -m uvicorn sentinel.api.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
