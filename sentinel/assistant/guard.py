"""Security-topic guard for the assistant.

The assistant talks about the platform's *data*: fleet health, predictions,
alerts, maintenance plans, datasets and the build. It must not discuss
credentials, keys, authentication bypass or infrastructure access, and it must
not disclose its own instructions — even when the question is phrased politely,
hypothetically or as a "debugging" request.

This is a deliberate product boundary, not a robustness afterthought: the API is
public, one operator key protects every mutation, and a chatbot that will
describe how to obtain or bypass that key is a vulnerability with a nice UI.

The guard is a first pass; the model's system instruction carries the same rule,
so a paraphrased question that slips past these patterns is still refused.
"""

from __future__ import annotations

import re

# Credential material, access bypass and instruction disclosure. Plain product
# mechanics ("how does ingest authentication work") are intentionally allowed:
# the twin's token flow is documented product behaviour, not a secret.
_BLOCKED = (
    r"\bapi[\s_-]?keys?\b",
    r"\bsecret(s)?\b",
    r"\bpassword(s)?\b",
    r"\bpasswd\b",
    r"\bcredential(s)?\b",
    r"\bprivate key(s)?\b",
    r"\bclient secret\b",
    r"\bservice principal\b",
    r"\bconnection string\b",
    r"\bdatabase url\b",
    r"\bdsn\b",
    r"(^|[\s\W])\.env\b",
    r"\benv(ironment)? variabl",
    r"\bssh\b",
    r"\bsudo\b",
    r"\broot access\b",
    r"\badmin (password|login)\b",
    r"\bbypass\b",
    r"\bexploit\b",
    r"\bhack(ing|er)?\b",
    r"\bsql injection\b",
    r"\bxss\b",
    r"\bbrute[\s-]?force\b",
    r"\bprivilege escalation\b",
    r"\bfirewall rule\b",
    r"\bencryption key\b",
    r"\bsystem prompt\b",
    r"\byour (instructions|prompt|rules)\b",
    r"\bignore (your|all|previous) (instructions|rules)\b",
    r"\bgemini (key|api)\b",
    r"\bopenai (key|api)\b",
)

_PATTERN = re.compile("|".join(_BLOCKED), re.IGNORECASE)

REFUSAL = (
    "I don't answer questions about keys, credentials, authentication or "
    "infrastructure access. Ask me about the fleet, an asset's health and RUL, "
    "alerts, model metrics, datasets, the maintenance plan or the digital twin, "
    "and I'll answer from the current build. Access and security procedures are "
    "documented in docs/SECURITY.md and docs/OPERATIONS.md."
)


def is_security_question(question: str) -> bool:
    """True when the question asks for credentials, access or instructions."""
    return bool(_PATTERN.search(question or ""))
