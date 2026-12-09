"""Very simple in-memory rate limiter (PRD 7.6).

Good enough for one server process. When we run several servers we move
this to Redis (the PRD plans for that)."""
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

_hits: dict[str, deque] = defaultdict(deque)


def hit(key: str, limit: int, window_seconds: int) -> None:
    """Record one attempt. Raises HTTP 429 if `key` made > `limit` in the window."""
    now = time.monotonic()
    q = _hits[key]
    while q and q[0] <= now - window_seconds:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(status_code=429, detail="too_many_requests")
    q.append(now)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def reset() -> None:
    _hits.clear()  # used by tests
