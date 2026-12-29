"""The Overpass API as the server calls it: one short request at a time, failures as errors.

The ``sitemap-osm`` command line retries for minutes; a request handler cannot, so the client
here tries each endpoint once within one overall timeout and raises :class:`OverpassError`
when none answers. A reply is also limited in size, in points and in the time it may take to
arrive. Endpoints take it through :func:`get_overpass_client`, which tests override.
"""

import asyncio
import http.client
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Protocol

from divelog_server.tools.common import user_agent
from divelog_server.tools.sitemap_osm import OVERPASS, overpass_query

TIMEOUT_S = 15.0
MAX_BYTES = 16 * 1024 * 1024
MAX_POINTS = 250_000
CHUNK_BYTES = 64 * 1024


class OverpassError(RuntimeError):
    """No Overpass endpoint answered in time with usable JSON."""


class OverpassClient(Protocol):
    """Anything that returns the Overpass JSON for the features around a point."""

    async def fetch(self, lat: float, lon: float, radius_m: int) -> dict[str, Any]:
        """The Overpass response with geometry; raises :class:`OverpassError` on failure."""
        ...


class HttpOverpassClient:
    """The public Overpass endpoints over HTTP, one request in flight per process.

    Parameters
    ----------
    endpoints
        Interpreter URLs, tried in order until one answers.
    timeout_s
        Time in which an endpoint must start to answer, every endpoint included. The whole
        call, the download included, ends after twice this.
    """

    def __init__(self, endpoints: tuple[str, ...] = OVERPASS, timeout_s: float = TIMEOUT_S):
        self.endpoints = endpoints
        self.timeout_s = timeout_s
        self.lock = asyncio.Lock()

    async def fetch(self, lat: float, lon: float, radius_m: int) -> dict[str, Any]:
        """The Overpass response for the features within ``radius_m`` of the point."""
        async with self.lock:
            try:
                return await asyncio.wait_for(
                    asyncio.to_thread(self._fetch, lat, lon, radius_m), 2 * self.timeout_s
                )
            except TimeoutError as exc:
                raise self._no_answer("reply not complete") from exc

    def _no_answer(self, reason: str) -> OverpassError:
        """The error for a call that ran out of endpoints or time."""
        return OverpassError(f"Overpass did not answer within {self.timeout_s:.0f} s ({reason})")

    def _fetch(self, lat: float, lon: float, radius_m: int) -> dict[str, Any]:
        """Blocking request, run off the event loop."""
        query = overpass_query(lat, lon, radius_m, timeout_s=int(self.timeout_s))
        body = urllib.parse.urlencode({"data": query}).encode()
        started = time.monotonic()
        deadline = started + self.timeout_s
        cutoff = started + 2 * self.timeout_s
        last = "no endpoint configured"
        for endpoint in self.endpoints:
            remaining = deadline - time.monotonic()
            if remaining <= 0.5:
                break
            request = urllib.request.Request(
                endpoint, data=body, headers={"User-Agent": user_agent()}, method="POST"
            )
            try:
                with urllib.request.urlopen(request, timeout=remaining) as response:
                    data = json.loads(_read(response, cutoff))
            except (OSError, http.client.HTTPException, ValueError) as exc:
                last = f"{endpoint}: {exc}"
                continue
            if isinstance(data, dict):
                if _point_count(data) > MAX_POINTS:
                    raise OverpassError("Too much map data here; ask for a smaller radius")
                return data
            last = f"{endpoint}: unexpected response"
        raise self._no_answer(last)


def _read(response: http.client.HTTPResponse, cutoff: float) -> bytes:
    """The reply body, read piece by piece up to ``MAX_BYTES`` and until ``cutoff``."""
    body = bytearray()
    while piece := response.read1(CHUNK_BYTES):
        body += piece
        if len(body) > MAX_BYTES:
            raise OverpassError("Too much map data here; ask for a smaller radius")
        if time.monotonic() > cutoff:
            raise TimeoutError("reply not complete")
    return bytes(body)


def _point_count(data: dict[str, Any]) -> int:
    """Elements, relation members and geometry points of a reply."""
    total = 0
    for element in data.get("elements", []):
        total += 1 + len(element.get("geometry", []))
        for member in element.get("members", []):
            total += 1 + len(member.get("geometry", []))
    return total


_client: OverpassClient | None = None


def get_overpass_client() -> OverpassClient:
    """The process-wide Overpass client; a FastAPI dependency."""
    global _client
    if _client is None:
        _client = HttpOverpassClient()
    return _client
