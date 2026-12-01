"""Build the payload the assistant is allowed to reason over.

Everything here comes from the exported snapshot (a build artifact), so the
model phrases facts that the pipeline produced. Nothing is generated: if a
number is not in this context, the model is instructed to say it is missing.

The builder is also the security boundary for *data*: any key that could carry
credential material or an internal address is dropped recursively before the
payload leaves the process, and the whole document is size-bounded.
"""

from __future__ import annotations

import json
import re
from typing import Any

MAX_CONTEXT_CHARS = 9000
MAX_ALERTS = 10
MAX_ASSETS = 8

_SENSITIVE_KEY = re.compile(
    r"(^|[_\W])(pass(word)?|secret|token|api_?key|credential|auth|dsn|"
    r"connection|database_url|salt|digest|hash|private|url|dsn)([_\W]|$)",
    re.IGNORECASE,
)


def _sanitize(value: Any, depth: int = 0) -> Any:
    """Drop credential-shaped keys and bound string length."""
    if depth > 4:
        return None
    if isinstance(value, dict):
        clean: dict[str, Any] = {}
        for key, item in value.items():
            name = str(key)
            if _SENSITIVE_KEY.search(name):
                continue
            if name in {"runtime", "series", "latest_sensors", "example", "eda"}:
                continue
            cleaned = _sanitize(item, depth + 1)
            if cleaned is not None:
                clean[name] = cleaned
        return clean
    if isinstance(value, (list, tuple)):
        items = [_sanitize(entry, depth + 1) for entry in value[:12]]
        return [item for item in items if item is not None]
    if isinstance(value, str):
        return value[:180]
    if isinstance(value, (int, float, bool)) or value is None:
        return value
    return str(value)[:120]


def _asset_view(asset: dict) -> dict:
    rul = asset.get("rul") or {}
    risk = rul.get("horizon_risk") or {}
    anomaly = asset.get("anomaly") or {}
    degradation = asset.get("degradation") or {}
    return {
        "id": asset.get("id"),
        "label": asset.get("label"),
        "status": asset.get("status"),
        "health_score": asset.get("health_score"),
        "cycle": asset.get("cycle"),
        "lifetime": asset.get("lifetime"),
        "rul_estimate": rul.get("estimate"),
        "rul_lower": rul.get("lower"),
        "rul_upper": rul.get("upper"),
        "risk_10": risk.get("10"),
        "risk_30": risk.get("30"),
        "anomaly_score": anomaly.get("score"),
        "anomaly_severity": anomaly.get("severity"),
        "degradation": degradation.get("direction"),
    }


def _alert_view(alert: dict) -> dict:
    message = str(alert.get("message") or "")
    return {
        "asset_id": alert.get("asset_id"),
        "label": alert.get("label"),
        "kind": alert.get("kind"),
        "severity": alert.get("severity"),
        "cycle": alert.get("cycle"),
        "message": message[:160],
    }


def build_context(snapshot: dict) -> dict:
    """A compact, sanitized view of the current build for the assistant."""
    meta = snapshot.get("meta") or {}
    fleet = (snapshot.get("fleet") or {}).get("summary") or {}
    assets = sorted(
        snapshot.get("assets") or [],
        key=lambda asset: float(asset.get("health_score") or 0),
    )[:MAX_ASSETS]
    alerts = snapshot.get("alerts") or []
    maintenance = snapshot.get("maintenance") or {}
    forecast = snapshot.get("forecast") or {}
    predictive = snapshot.get("predictive") or {}

    severities: dict[str, int] = {}
    for alert in alerts:
        severity = str(alert.get("severity") or "unknown")
        severities[severity] = severities.get(severity, 0) + 1

    context = {
        "product": "SENTINEL — industrial intelligence and predictive maintenance console",
        "build": {
            "version": meta.get("build_version"),
            "generated_at": meta.get("generated_at"),
            "datasets": meta.get("dataset_versions"),
        },
        "fleet": {"summary": _sanitize(fleet)},
        "lowest_health_assets": [_asset_view(asset) for asset in assets],
        "alerts": {
            "total": len(alerts),
            "by_severity": severities,
            "recent": [_alert_view(alert) for alert in alerts[:MAX_ALERTS]],
        },
        "predictive": _sanitize({
            "model": predictive.get("model"),
            "method": predictive.get("method"),
            "highest_risk": (predictive.get("highest_risk") or [])[:5],
        }),
        "maintenance": _sanitize({
            "budget": maintenance.get("budget"),
            "spent": maintenance.get("spent"),
            "expected_avoided_loss": maintenance.get("expected_avoided_loss"),
            "planned_downtime_hours": maintenance.get("expected_downtime_hours"),
            "selected": (maintenance.get("selected") or [])[:6],
            "assumptions": (maintenance.get("assumptions") or maintenance.get("notes")),
        }),
        "forecasting": _sanitize({
            "best": forecast.get("best"),
            "comparison": forecast.get("comparison"),
            "summary": forecast.get("summary"),
            "limitations": forecast.get("limitations"),
        }),
        "models": _sanitize(snapshot.get("models") or []),
        "datasets": _sanitize(snapshot.get("datasets") or []),
        "pages": [
            "/ fleet overview", "/assets machine intelligence", "/assets/{id} digital twin",
            "/live replay monitoring", "/predictive analytics", "/anomalies alert inbox",
            "/rul intelligence", "/forecast sensor forecasting", "/explainability",
            "/maintenance optimiser", "/analytics history", "/models laboratory",
            "/onboarding plant data", "/datasets", "/settings",
        ],
    }

    # Keep the prompt bounded: drop detail rather than truncate JSON mid-object.
    # Every branch must shrink the payload, and the pass count is bounded so a
    # future section that cannot shrink turns into a slightly larger prompt
    # instead of a hung request.
    def _shrink() -> bool:
        """Remove the largest optional detail first; False when nothing is left."""
        models = context.get("models")
        if models:
            models.pop()
            return True
        datasets = context.get("datasets")
        if datasets:
            datasets.pop()
            return True
        forecasting = context.get("forecasting") or {}
        for field in ("comparison", "summary", "limitations"):
            if forecasting.get(field):
                forecasting[field] = None
                return True
        selected = (context.get("maintenance") or {}).get("selected")
        if isinstance(selected, list) and len(selected) > 2:
            selected.pop()
            return True
        risk = (context.get("predictive") or {}).get("highest_risk")
        if isinstance(risk, list) and len(risk) > 2:
            risk.pop()
            return True
        # Assets and alerts are what questions are actually about: keep a floor.
        if len(context["alerts"]["recent"]) > 3:
            context["alerts"]["recent"].pop()
            return True
        if len(context["lowest_health_assets"]) > 3:
            context["lowest_health_assets"].pop()
            return True
        return False

    for _ in range(40):
        if len(json.dumps(context, default=str)) <= MAX_CONTEXT_CHARS:
            break
        if not _shrink():
            break

    return context
