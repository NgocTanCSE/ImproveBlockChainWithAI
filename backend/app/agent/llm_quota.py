"""Phase 5b: per-agent Cloudflare Workers AI quota tracking (offline-first).

Keeps the crew within CF free-tier limits (default ~30 req/min) and forces a
local_offline fallback when the per-agent budget is exhausted.
Backend: Redis (shared across workers, 60s window, TTL) else in-memory (thread-safe).
"""
from __future__ import annotations
import logging, os, threading, time
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)
_DEFAULT_RPM = int(os.getenv("CLOUDFLARE_MODEL_MAX_TOKENS_PER_MIN", "30"))


class LLMQuota:
    _lock = threading.Lock()

    def __init__(self, per_minute: int = _DEFAULT_RPM, redis_url: Optional[str] = None):
        self.per_minute = max(1, per_minute)
        self.redis_url = redis_url or os.getenv("REDIS_URL")
        self._mem: Dict[str, list] = {}
        self._r = None
        if self.redis_url:
            try:
                import redis
                self._r = redis.from_url(self.redis_url, decode_responses=True)
            except Exception as e:  # noqa: BLE001
                logger.warning(f"LLMQuota: Redis unavailable ({e}); using in-memory counter")

    def _key(self, agent: str, model: str) -> str:
        return f"{agent}|{model}"

    def _redis_used(self, agent: str, model: str) -> int:
        if not self._r:
            return 0
        try:
            return int(self._r.get(f"agent:llm_quota:{self._key(agent, model)}") or 0)
        except Exception:  # noqa: BLE001
            return 0

    def remaining(self, agent: str = "default", model: str = "default") -> int:
        k = self._key(agent, model)
        used = self._redis_used(agent, model)
        with self._lock:
            ts = list(self._mem.get(k, []))
            now = time.time()
            while ts and now - ts[0] >= 60.0:
                ts.pop(0)
            used = max(used, len(ts))
        return max(0, self.per_minute - used)

    def consume(self, agent: str = "default", model: str = "default", n: int = 1) -> bool:
        """True if budget allows (and reserves n); False if exhausted -> caller falls back."""
        k = self._key(agent, model)
        now = time.time()
        if self._r:
            try:
                key = f"agent:llm_quota:{k}"
                cur = int(self._r.get(key) or 0)
                if cur + n > self.per_minute:
                    return False
                with self._r.pipeline() as pipe:
                    pipe.incrby(key, n); pipe.expire(key, 60); pipe.execute()
                return True
            except Exception as e:  # noqa: BLE001
                logger.debug(f"LLMQuota Redis failed ({e}); fall back to memory")
        with self._lock:
            ts = self._mem.setdefault(k, [])
            while ts and now - ts[0] >= 60.0:
                ts.pop(0)
            if len(ts) + n > self.per_minute:
                return False
            for _ in range(n):
                ts.append(now)
            return True

    def state(self, agent: str = "RiskAnalystAgent", model: str = "default") -> Dict[str, Any]:
        rem = self.remaining(agent, model)
        return {"agent": agent, "model": model, "per_minute": self.per_minute,
                "remaining": rem, "used": self.per_minute - rem, "backend": "redis" if self._r else "memory"}


_q: Optional[LLMQuota] = None
def get_quota() -> LLMQuota:
    global _q
    if _q is None:
        _q = LLMQuota()
    return _q
