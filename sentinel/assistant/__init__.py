"""Grounded assistant package.

The console's assistant answers from the platform payload. When a Gemini key is
configured the backend adds a *phrasing* layer on top of that payload — it is
never the source of a number. See DECISIONS D-022 and D-026.
"""

from sentinel.assistant.context import build_context
from sentinel.assistant.guard import REFUSAL, is_security_question
from sentinel.assistant.gemini import AssistantUnavailable, ask_gemini

__all__ = [
    "AssistantUnavailable",
    "REFUSAL",
    "ask_gemini",
    "build_context",
    "is_security_question",
]
