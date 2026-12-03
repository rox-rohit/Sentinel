"""Grounded assistant package.

The console's assistant answers from the platform payload. When a provider key
(Gemini, OpenAI or Anthropic) is configured the backend adds a *phrasing* layer on
top of that payload — it is never the source of a number. See DECISIONS D-022,
D-026 and D-027.
"""

from sentinel.assistant.context import build_context
from sentinel.assistant.guard import REFUSAL, is_security_question
from sentinel.assistant.providers import (
    AssistantUnavailable,
    ask_provider,
    resolve_provider,
    status_payload,
)

__all__ = [
    "AssistantUnavailable",
    "REFUSAL",
    "ask_provider",
    "build_context",
    "is_security_question",
    "resolve_provider",
    "status_payload",
]
