"""Build provenance for the deployed API.

The GitHub Actions deploy job writes ``artifacts/build-info.json`` into the
packaged API and sets ``SENTINEL_BUILD_COMMIT`` / ``SENTINEL_BUILD_TIME`` as App
Service settings. The environment wins over the packaged file, because a new zip
can be deployed onto an instance whose package file is stale, while an app
setting is applied with the deployment itself.

The point is to make "which commit is actually serving traffic" a single HTTP
call instead of a guess, so the deploy pipeline can refuse to report success for
a stale instance and an operator can tell a rollback from a stuck deploy.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

from sentinel.config import ARTIFACTS

UNKNOWN = "unknown"
COMMIT_ENV = "SENTINEL_BUILD_COMMIT"
BUILT_AT_ENV = "SENTINEL_BUILD_TIME"
RUN_ENV = "SENTINEL_BUILD_RUN"


def _packaged() -> dict:
    path: Path = ARTIFACTS / "build-info.json"
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def build_info() -> dict:
    """Commit, build time and run id for this instance, with their source."""
    packaged = _packaged()
    env_commit = (os.environ.get(COMMIT_ENV) or "").strip()
    commit = env_commit or str(packaged.get("commit") or UNKNOWN)
    built_at = (
        (os.environ.get(BUILT_AT_ENV) or "").strip()
        or str(packaged.get("built_at") or UNKNOWN)
    )
    run_id = (os.environ.get(RUN_ENV) or "").strip() or packaged.get("run_id")

    if env_commit:
        source = "environment"
    elif packaged:
        source = "package"
    else:
        source = UNKNOWN

    return {
        "commit": commit,
        "short_commit": commit[:7] if commit != UNKNOWN else UNKNOWN,
        "built_at": built_at,
        "run_id": str(run_id) if run_id else None,
        "source": source,
    }
