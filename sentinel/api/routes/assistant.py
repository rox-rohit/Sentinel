"""Grounded assistant routes.

``POST /assistant/ask`` answers from the exported build snapshot. Two layers:

* the security guard refuses credential/access/instruction questions before any
  provider call, so a public endpoint cannot be talked into describing how to
  reach the deployment;
* when ``SENTINEL_GEMINI_API_KEY`` is configured, Gemini phrases the grounded
  context; otherwise the route answers 503 and the console falls back to its
  local deterministic retrieval (which needs no key and works from the snapshot).

The per-process rate limit exists to protect the owner's provider quota, not to
replace the gateway limit: a single operator console is the expected caller.
"""

from __future__ import annotations

import time
from collections import deque

from fastapi import APIRouter, Depends, HTTPException

from sentinel.api.deps import service_dependency
from sentinel.api.schemas import AssistantAskRequest
from sentinel.assistant import (REFUSAL, AssistantUnavailable, ask_gemini, build_context,
                                is_security_question)
from sentinel.assistant.gemini import configured_model
from sentinel.config import settings
from sentinel.inference.service import SentinelService

router = APIRouter(tags=["assistant"])

_WINDOW_SECONDS = 60.0
_hits: deque[float] = deque()


def _rate_limited() -> bool:
    limit = settings.assistant_requests_per_minute
    if limit <= 0:
        return False
    now = time.monotonic()
    while _hits and now - _hits[0] > _WINDOW_SECONDS:
        _hits.popleft()
    if len(_hits) >= limit:
        return True
    _hits.append(now)
    return False


@router.get("/assistant/status", summary="Whether the grounded assistant has a provider key")
def assistant_status() -> dict:
    enabled = bool(settings.gemini_api_key)
    return {
        "enabled": enabled,
        "model": configured_model() if enabled else None,
        "grounded": True,
        "guard": "keys, credentials, access and instruction questions are refused",
        "fallback": "local retrieval in the console",
    }


@router.post("/assistant/ask", summary="Ask the console assistant")
def ask(payload: AssistantAskRequest,
        service: SentinelService = Depends(service_dependency)) -> dict:
    question = payload.question.strip()
    context = build_context(service.snapshot())
    build = context["build"]["version"]

    # Refused before any provider call: this decision must not depend on a model.
    if is_security_question(question):
        return {
            "answer": REFUSAL,
            "source": "guard",
            "model": None,
            "build": build,
        }

    if _rate_limited():
        raise HTTPException(
            status_code=429,
            detail="Too many assistant questions in the last minute; try again shortly.",
        )

    try:
        result = ask_gemini(question, context)
    except AssistantUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    return {
        "answer": result["answer"],
        "source": "gemini",
        "model": result["model"],
        "build": build,
    }
