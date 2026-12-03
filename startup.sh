#!/usr/bin/env bash
# App Service startup.
#
# Three layouts occur on this app, and the service must start from the one that
# actually holds the current package:
#   * compressed — the deployment leaves `output.tar.zst` + `oryx-manifest.toml`
#     in /home/site/wwwroot and Oryx extracts a copy under /tmp, invoking this
#     script with that directory as the working directory;
#   * decompressed — the build output was extracted into /home/site/wwwroot, so
#     `sentinel/`, `antenv/` and this script sit together;
#   * stale — a restart dropped Oryx's /tmp extraction and /home/site/wwwroot
#     still holds the previous deployment's tree. The package is present and
#     newer than that tree, so it is unpacked here instead of served from it.
#
# Running from the wrong one serves the previous deployment's code, which is
# exactly what happened: deployments reported success while /version kept
# reporting the commit that was already running.
set -euo pipefail

DEBUG=/home/site/wwwroot/startup-debug.log

# Oryx exports the extracted build's site-packages; its app path is the prefix
# above `antenv/lib/python3.x/site-packages`. Prefer that over the working
# directory and wwwroot, which can still hold the previous deployment's tree.
find_app_root() {
  local candidate
  if [ -n "${PYTHONPATH:-}" ]; then
    candidate="$(printf '%s' "${PYTHONPATH%%:*}" \
      | sed -E 's#/antenv/lib/python3[^/]*/site-packages$##')"
    if [ -n "$candidate" ] && [ -d "$candidate/sentinel" ]; then
      printf '%s' "$candidate"
      return 0
    fi
  fi
  if [ -d "$(pwd)/sentinel" ]; then
    printf '%s' "$(pwd)"
    return 0
  fi
  printf '%s' /home/site/wwwroot
}

PY=""
for candidate in /opt/python/*/bin/python3.15 /opt/python/*/bin/python3 \
                 /usr/local/bin/python3.15 /usr/bin/python3.15; do
  if [ -x "$candidate" ]; then
    PY="$candidate"
    break
  fi
done

APP_ROOT="$(find_app_root)"
cd "$APP_ROOT"

{
  echo "started $(date -u +%FT%TZ)"
  echo "app root: $APP_ROOT"
  ls -d /opt/python/* 2>/dev/null || true
  command -v python3.15 || true
} > "$DEBUG" 2>&1 || true

# A build that only left `output.tar.zst` behind is unpacked here. The stamp is
# the package's own mtime, so a new deployment always unpacks once and a restart
# of the same package reuses the extraction; if either step fails, the service
# keeps starting from whatever tree it had rather than refusing to boot.
PACKAGE=/home/site/wwwroot/output.tar.zst
STAMP=/home/site/wwwroot/.package-stamp
DEST=/tmp/sentinel-package

unpack_package() {
  rm -rf "$DEST"
  mkdir -p "$DEST"
  if [ -z "$PY" ]; then
    return 1
  fi
  if "$PY" - "$PACKAGE" "$DEST" <<'PY' >> "$DEBUG" 2>&1
import sys
import tarfile

src, dst = sys.argv[1], sys.argv[2]
try:
    from compression import zstd
except ImportError:  # Python < 3.14 has no stdlib zstd
    raise SystemExit("no compression.zstd in this runtime")

with zstd.ZstdFile(src) as handle, tarfile.open(fileobj=handle) as archive:
    archive.extractall(dst)
PY
  then
    [ -f "$DEST/sentinel/api/main.py" ]
  else
    return 1
  fi
}

if [ -f "$PACKAGE" ]; then
  WANT="$(date -u -r "$PACKAGE" +%s 2>/dev/null || echo 0)"
  HAVE="$(cat "$STAMP" 2>/dev/null || echo none)"
  if [ "$WANT" != "$HAVE" ] && unpack_package; then
    printf '%s' "$WANT" > "$STAMP"
    echo "unpacked package into $DEST" >> "$DEBUG"
  fi
  # Prefer the package tree whenever it is the current one — a leftover
  # extraction from an older deployment must not win over this one.
  if [ -f "$DEST/sentinel/api/main.py" ] \
     && [ "$(cat "$STAMP" 2>/dev/null || echo none)" = "$WANT" ]; then
    APP_ROOT="$DEST"
    cd "$APP_ROOT"
    echo "package root: $APP_ROOT" >> "$DEBUG"
  fi
fi

# Oryx exports PYTHONPATH for the extracted environment. Fall back to the
# virtualenv prefixes only when it did not, or when the package sits next to an
# extracted antenv.
SITE_PACKAGES=""
for candidate in "$APP_ROOT/antenv/lib/python3.15/site-packages" \
                 /home/site/wwwroot/antenv/lib/python3.15/site-packages; do
  if [ -d "$candidate" ]; then
    SITE_PACKAGES="$candidate"
    break
  fi
done

if [ -n "$PY" ]; then
  PREFIX="$(dirname "$(dirname "$PY")")"
  export LD_LIBRARY_PATH="$PREFIX/lib:${LD_LIBRARY_PATH:-}"
  if [ -n "$SITE_PACKAGES" ]; then
    export PYTHONPATH="$SITE_PACKAGES"
  fi
  echo "runtime python: $PY (prefix $PREFIX)" >> "$DEBUG"
elif [ -d "$APP_ROOT/antenv/bin" ]; then
  export PATH="$APP_ROOT/antenv/bin:$PATH"
  PY=python
  echo "falling back to venv python" >> "$DEBUG"
else
  PY=python3
fi
echo "site-packages: ${SITE_PACKAGES:-inherited PYTHONPATH}" >> "$DEBUG"

echo "import check:" >> "$DEBUG"
"$PY" -c "import fastapi, uvicorn, websockets; print('deps ok')" >> "$DEBUG" 2>&1 || \
  echo "dependency check failed" >> "$DEBUG"

"$PY" -m sentinel.store.seed >> "$DEBUG" 2>&1
exec "$PY" -m uvicorn sentinel.api.main:app \
  --host 0.0.0.0 \
  --port "${PORT:-8000}" \
  --proxy-headers \
  --forwarded-allow-ips='*'
