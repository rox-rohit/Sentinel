"""Health, readiness, provenance and operator-identity tests.

The deploy pipeline depends on these contracts: it asserts ``/health/ready``
before reporting a release, and it compares ``/version`` with the commit it
built, so both must stay stable and honest.
"""

from __future__ import annotations

import asyncio
from dataclasses import replace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from sentinel.api import deps
from sentinel.api.main import app
from sentinel.config import ARTIFACTS, settings

client = TestClient(app)


def test_liveness_answers_without_touching_storage():
    response = client.get("/api/v1/health/live")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok" and body["product"] == "SENTINEL"


def test_version_reports_provenance_and_operator():
    response = client.get("/api/v1/version")
    assert response.status_code == 200
    body = response.json()
    # The commit is "unknown" only outside a packaged build, which is a state the
    # response must be able to describe rather than invent a hash for.
    assert isinstance(body["commit"], str) and body["commit"]
    assert body["short_commit"] == (body["commit"][:7] if body["commit"] != "unknown" else "unknown")
    assert body["source"] in {"environment", "package", "unknown"}
    assert body["operator"] == settings.operator_name
    assert body["mutations_require_key"] == settings.require_api_key


@pytest.mark.skipif(
    not (ARTIFACTS / "snapshot.json").exists(),
    reason="run `python -m sentinel.pipelines.build` first",
)
def test_readiness_requires_the_database_and_the_artifacts():
    response = client.get("/api/v1/health/ready")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"
    assert body["artifacts_ready"] is True
    assert body["artifacts"], "readiness must name the artifacts it checked"


def test_operator_identity_requires_the_configured_key(monkeypatch):
    guarded = replace(deps.settings, api_key="operator-secret", require_api_key=True)
    monkeypatch.setattr(deps, "settings", guarded)

    with pytest.raises(HTTPException) as missing:
        asyncio.run(deps.operator_identity(None))
    assert missing.value.status_code == 401

    with pytest.raises(HTTPException) as wrong:
        asyncio.run(deps.operator_identity("not-the-key"))
    assert wrong.value.status_code == 401

    assert asyncio.run(deps.operator_identity("operator-secret")) == guarded.operator_name


def test_operator_identity_fails_closed_without_a_configured_key(monkeypatch):
    guarded = replace(deps.settings, api_key=None, require_api_key=True)
    monkeypatch.setattr(deps, "settings", guarded)

    with pytest.raises(HTTPException) as exc:
        asyncio.run(deps.operator_identity(None))
    assert exc.value.status_code == 503
