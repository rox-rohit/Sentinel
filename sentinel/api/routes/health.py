"""Health, readiness and build-provenance routes.

Three questions are deliberately separate:

* ``/health/live`` — is the process able to answer at all (load balancer probe);
* ``/health/ready`` — is the database reachable and are the model artifacts
  loaded (503 when not), which is what a deploy or uptime check must assert;
* ``/version`` — which commit and build is this instance actually serving.

``/health`` stays as the combined status the console has always polled.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy import text

from sentinel import __version__
from sentinel.api.deps import service_dependency
from sentinel.build_info import build_info
from sentinel.config import settings
from sentinel.inference.service import SentinelService
from sentinel.logging_setup import get_logger
from sentinel.store.db import session_scope

log = get_logger("api.health")

router = APIRouter(tags=["system"])


def _database_ready() -> tuple[bool, str]:
    try:
        with session_scope() as session:
            session.execute(text("SELECT 1"))
        return True, "ok"
    except Exception as exc:  # noqa: BLE001 - any failure means "not ready"
        log.warning("readiness: database check failed: %s", exc)
        return False, "database unreachable"


@router.get("/health", summary="Liveness and artifact readiness")
def health(service: SentinelService = Depends(service_dependency)) -> dict:
    status = service.system_status()
    return {
        "status": status["status"],
        "product": status["product"],
        "snapshot_age_seconds": status["snapshot"]["age_seconds"],
        "build_version": status["snapshot"]["build_version"],
        "artifacts_ready": all(status["artifacts"].values()),
        "commit": build_info()["commit"],
    }


@router.get("/health/live", summary="Liveness only: the process answers requests")
def live() -> dict:
    return {"status": "ok", "product": "SENTINEL", "version": __version__}


@router.get("/health/ready", summary="Readiness: database and model artifacts")
def ready(service: SentinelService = Depends(service_dependency)) -> JSONResponse:
    database_ok, database_detail = _database_ready()
    status = service.system_status()
    artifacts_ready = all(status["artifacts"].values())
    healthy = database_ok and artifacts_ready
    payload = {
        "status": "ok" if healthy else "not_ready",
        "database": database_detail,
        "artifacts_ready": artifacts_ready,
        "artifacts": status["artifacts"],
        "snapshot_age_seconds": status["snapshot"]["age_seconds"],
        "build_version": status["snapshot"]["build_version"],
        **build_info(),
    }
    return JSONResponse(status_code=200 if healthy else 503, content=payload)


@router.get("/version", summary="Deployed build provenance")
def version() -> dict:
    return {
        "product": "SENTINEL",
        "version": __version__,
        "api": settings.api_prefix,
        "operator": settings.operator_name,
        "mutations_require_key": bool(settings.require_api_key),
        **build_info(),
    }


@router.get("/system/status", summary="Full system status")
def system_status(service: SentinelService = Depends(service_dependency)) -> dict:
    return service.system_status()
