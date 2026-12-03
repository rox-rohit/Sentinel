"""Build provenance for the deployed API.

The GitHub Actions deploy job writes ``artifacts/build-info.json`` into the
packaged API and sets ``SENTINEL_BUILD_COMMIT`` / ``SENTINEL_BUILD_TIME`` as App
Service settings.

The *packaged file wins* over the environment. The deploy job applies the
settings only after it has proved the instance serves the new commit, so an
environment-first precedence makes ``/version`` report the previous commit for
the whole window in which the gate is looking for the new one — the gate could
never pass, and every run ended in a rollback. The packaged file travels inside
the artifact whose tests passed, so it is also the more honest source. The
settings stay as a fallback (and as an audit trail the deploy job writes once the
gate has passed).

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
    packaged_commit = str(packaged.get("commit") or "").strip()
    env_commit = (os.environ.get(COMMIT_ENV) or "").strip()
    commit = packaged_commit or env_commit or UNKNOWN
    built_at = (
        str(packaged.get("built_at") or "").strip()
        or (os.environ.get(BUILT_AT_ENV) or "").strip()
        or UNKNOWN
    )
    run_id = packaged.get("run_id") or (os.environ.get(RUN_ENV) or "").strip()

    if packaged_commit:
        source = "package"
    elif env_commit:
        source = "environment"
    else:
        source = UNKNOWN

    return {
        "commit": commit,
        "short_commit": commit[:7] if commit != UNKNOWN else UNKNOWN,
        "built_at": built_at,
        "run_id": str(run_id) if run_id else None,
        "source": source,
    }
