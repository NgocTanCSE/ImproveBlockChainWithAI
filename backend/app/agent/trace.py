"""Lightweight agent run identifiers.

Redis-backed tracing / session memory was removed: it only ever wrote data
(trace lists, session summaries) that nothing read back, and it was never wired
up in practice. The trace-id helper is kept because agents return a trace_id in
their responses.
"""
from __future__ import annotations

import uuid


def new_trace_id() -> str:
    return uuid.uuid4().hex
