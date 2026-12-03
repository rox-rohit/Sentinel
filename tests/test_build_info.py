"""Provenance precedence: the deployed package wins over a stale app setting.

The deploy job applies ``SENTINEL_BUILD_COMMIT`` only after its gate has passed,
so if the environment won, ``/version`` would keep reporting the previous commit
for exactly the window in which the gate looks for the new one.
"""

from __future__ import annotations

import json

from sentinel.build_info import build_info


def _write_package(tmp_path, payload: dict):
    (tmp_path / "build-info.json").write_text(json.dumps(payload), encoding="utf-8")
    return tmp_path


def test_packaged_provenance_wins_over_a_stale_setting(monkeypatch, tmp_path):
    monkeypatch.setattr("sentinel.build_info.ARTIFACTS", _write_package(tmp_path, {
        "commit": "a" * 40,
        "built_at": "2026-12-03T21:54:43Z",
        "run_id": "47209141945",
    }))
    monkeypatch.setenv("SENTINEL_BUILD_COMMIT", "b" * 40)
    monkeypatch.setenv("SENTINEL_BUILD_TIME", "2026-12-03T15:03:25Z")

    info = build_info()

    assert info["commit"] == "a" * 40
    assert info["short_commit"] == "a" * 7
    assert info["built_at"] == "2026-12-03T21:54:43Z"
    assert info["run_id"] == "47209141945"
    assert info["source"] == "package"


def test_settings_are_used_when_the_package_carries_no_provenance(monkeypatch, tmp_path):
    monkeypatch.setattr("sentinel.build_info.ARTIFACTS", tmp_path)
    monkeypatch.setenv("SENTINEL_BUILD_COMMIT", "c" * 40)
    monkeypatch.setenv("SENTINEL_BUILD_TIME", "2026-12-03T15:03:25Z")
    monkeypatch.setenv("SENTINEL_BUILD_RUN", "47131582220")

    info = build_info()

    assert info["commit"] == "c" * 40
    assert info["source"] == "environment"
    assert info["run_id"] == "47131582220"


def test_no_provenance_reports_unknown(monkeypatch, tmp_path):
    import os

    monkeypatch.setattr("sentinel.build_info.ARTIFACTS", tmp_path)
    for name in ("SENTINEL_BUILD_COMMIT", "SENTINEL_BUILD_TIME", "SENTINEL_BUILD_RUN"):
        monkeypatch.delenv(name, raising=False)
    assert os.environ.get("SENTINEL_BUILD_COMMIT") is None

    info = build_info()

    assert info["commit"] == "unknown"
    assert info["source"] == "unknown"
