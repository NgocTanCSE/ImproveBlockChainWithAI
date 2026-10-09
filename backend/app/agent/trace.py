"""Phase 4: Redis-backed session memory + trace logging for agents.

No hard Redis dependency: if REDIS_URL is unset or the connection fails,
trace_event / save_session / load_session become cheap no-ops so agents keep
working 100% offline.
"""
from __future__ import annotations

import json
import logging
import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

_client: Optional[Any] = None  # lazily cached redis client


def _get_redis() -> Optional[Any]:
    global _client
    if _client is None:
        url = os.getenv("REDIS_URL")
        if not url:
            return None
        try:
            import redis
            _client = redis.from_url(url, decode_responses=True)
        except Exception as e:  # noqa: BLE001
            logger.warning(f"Phase 4: Redis unavailable ({e}); tracing is no-op.")
    return _client


def new_trace_id() -> str:
    return uuid.uuid4().hex


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def trace_event(session_id: str, trace_id: str, step: str, data: Optional[Dict[str, Any]] = None) -> None:
    """Append a trace event to Redis LIST agent:trace:{session_id} (cap 200)."""
    r = _get_redis()
    if not r or not session_id:
        return
    payload = {"trace_id": trace_id, "step": step, "ts": now_iso(), "data": data or {}}
    try:
        pipe = r.pipeline()
        pipe.lpush(f"agent:trace:{session_id}", json.dumps(payload))
        pipe.ltrim(f"agent:trace:{session_id}", 0, 199)
        pipe.execute()
    except Exception as e:  # noqa: BLE001
        logger.debug(f"Phase 4 trace_event failed: {e}")


def save_session(session_id: str, summary: Dict[str, Any]) -> None:
    """Persist latest agent session summary in Redis (TTL 24h)."""
    r = _get_redis()
    if not r or not session_id:
        return
    try:
        r.setex(f"agent:session:{session_id}", 86400, json.dumps(summary))
    except Exception as e:  # noqa: BLE001
        logger.debug(f"Phase 4 save_session failed: {e}")


def load_session(session_id: Optional[str]) -> Dict[str, Any]:
    """Load a session summary (empty dict if missing/Redis down)."""
    if not session_id:
        return {}
    r = _get_redis()
    if not r:
        return {}
    try:
        raw = r.get(f"agent:session:{session_id}")
        return json.loads(raw) if raw else {}
    except Exception as e:  # noqa: BLE001
        logger.debug(f"Phase 4 load_session failed: {e}")
        return {}
