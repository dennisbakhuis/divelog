"""What the server works out about the overlay of a dive: where it lies on the map as it is now."""

from datetime import date
from typing import Literal

from pydantic import Field

from divelog_server.schemas.base import ApiModel
from divelog_server.schemas.sitemap import DiveMapPin, MapEdgeRef, Metres, Sparse

OverlayState = Literal["as-drawn", "follows", "look"]
LookReason = Literal["anew", "gone", "differs", "moved", "unknown"]


class OldPoint(ApiModel):
    x: Metres
    y: Metres


class OldStation(OldPoint):
    id: str


class OldShape(ApiModel):
    id: str
    points: list[OldPoint]


class OldMapOut(ApiModel):
    """As much of the map at an overlay's revision as placing the overlay needs; no names.

    ``known`` is False when the revision could not be found any more. ``size`` counts the
    stations, objects, lines and areas of the whole old map.
    """

    known: bool = True
    size: int = 0
    renamed: dict[str, str] = Field(default_factory=dict)
    nodes: list[OldStation] = Field(default_factory=list)
    edges: list[MapEdgeRef] = Field(default_factory=list)
    lines: list[OldShape] = Field(default_factory=list)
    areas: list[OldShape] = Field(default_factory=list)


class OverlayHelp(ApiModel):
    """How a dive's overlay stands on its map, with what the kit needs to place it.

    ``was`` is None when the map did not change since. With ``old_map`` the map was drawn anew:
    the dive comes with the map it was drawn on, or, where only the map of now is given, its
    overlay does not belong on that.
    """

    state: OverlayState
    reason: str = ""
    was: OldMapOut | None = None
    old_map: bool = False


class MapVersionOut(ApiModel):
    """One revision of a drawn map in the history; ``current`` marks the one in use."""

    revision: int
    date: date
    author: str | None
    note: str
    current: bool


class MapDiveOut(ApiModel):
    """A dive with an overlay on a map, and how that stands."""

    number: int
    title: str
    date: date
    visibility: str
    state: OverlayState
    reason: str


class MapInUseOut(ApiModel):
    """Why a map cannot be deleted: the dives with an overlay on it."""

    detail: str
    dives: list[MapDiveOut]


class PlacedPoint(Sparse):
    """``node`` is the station of the map of now, ``source`` the point of the overlay's part."""

    LEFT_OUT = frozenset({"node", "source"})

    x: float
    y: float
    node: str | None = None
    source: int | None = None


class PlacedLeg(Sparse):
    LEFT_OUT = frozenset({"kind"})

    how: Literal["follows", "drawn"]
    source: int
    kind: str | None = None


class PlacedPart(ApiModel):
    """A piece to draw in one stroke: a leg runs from the point at its place to the next one."""

    id: str
    points: list[PlacedPoint]
    legs: list[PlacedLeg]


class PlacedTurn(Sparse):
    """``part`` and ``point`` say where in ``parts``; None for a turn that is off the route."""

    LEFT_OUT = frozenset({"node"})

    x: float
    y: float
    node: str | None = None
    part: int | None
    point: int | None


class Similarity(ApiModel):
    """``x' = a*x - b*y + dx`` and ``y' = b*x + a*y + dy``: a move, turn and scale."""

    a: float = 1
    b: float = 0
    dx: float = 0
    dy: float = 0


class PlacedOverlay(ApiModel):
    """An overlay on the map as it is now; ``reason`` says why it needs a look, else empty."""

    state: OverlayState
    code: LookReason | None
    reason: str
    parts: list[PlacedPart]
    pins: list[DiveMapPin]
    turn: PlacedTurn | None
    moved: Similarity


class MapChangeDive(MapDiveOut):
    """What saving a map does to one dive: its overlay on the map of now and on the new one."""

    before: PlacedOverlay
    after: PlacedOverlay


class MapChangeOut(ApiModel):
    """What saving a map does to the dives drawn on it; nothing was saved.

    ``follow`` dives need nothing, ``look`` dives need a look; those come first in ``dives``.
    """

    follow: int
    look: int
    dives: list[MapChangeDive]
