"""The drawing model for site maps: cave stick maps and open-water site maps.

Coordinates are metres in plan view (x east, y south). Version 3 adds free lines (shorelines,
depth contours, dive paths), object pictograms, survey azimuths, a geographic origin and an
optional tracing underlay.
"""

from typing import Annotated, Any, ClassVar, Literal, Self, cast

from pydantic import (
    ConfigDict,
    Field,
    GetJsonSchemaHandler,
    SerializerFunctionWrapHandler,
    model_serializer,
    model_validator,
)
from pydantic.json_schema import JsonSchemaValue
from pydantic_core import CoreSchema

from divelog_server.schemas.base import ApiModel

MAX_METRES = 1_000_000
Metres = Annotated[float, Field(ge=-MAX_METRES, le=MAX_METRES)]
"""A place or length on a drawing; the map editor of the kit has the same limit."""
MapKind = Literal["stickmap", "sitemap"]
MapNodeType = Literal[
    "entrance",
    "station",
    "t",
    "jump",
    "restriction",
    "end",
    "air",
    "marker",
    "entry",
    "platform",
    "wreck",
    "object",
    "buoy",
    "hazard",
    "poi",
]
MapObjectKind = Literal[
    "bus",
    "car",
    "plane",
    "boat",
    "wreck",
    "platform",
    "wipkip",
    "statue",
    "container",
    "pipe",
    "tree",
    "ladder",
    "cage",
    "net",
    "anchor",
    "pinnacle",
    "house",
    "caravan",
    "lighthouse",
    "machine",
    "ruin",
    "gate",
    "reel",
    "postbox",
    "bridge",
    "shark",
    "hopper",
    "truck",
    "turtle",
    "bicycle",
    "motorbike",
    "tractor",
    "mobility",
    "train",
    "tank",
    "icecream",
    "sailboat",
    "rowboat",
    "speedboat",
    "submarine",
    "helicopter",
    "raft",
    "propeller",
    "mast",
    "funnel",
    "engine",
    "gun",
    "hatch",
    "buoy",
    "rack",
    "ring",
    "bell",
    "helmet",
    "cylinder",
    "scooter",
    "bathtub",
    "toilet",
    "chair",
    "table",
    "phonebox",
    "piano",
    "computer",
    "tent",
    "barbecue",
    "barrel",
    "tyres",
    "reefball",
    "block",
    "bricks",
    "beams",
    "poles",
    "amphora",
    "sticks",
    "rocket",
    "pyramid",
    "pillar",
    "roadsign",
    "sign",
    "chest",
    "skeleton",
    "gnome",
    "boulder",
    "coral",
    "trunk",
    "reeds",
    "spring",
    "shells",
    "fish",
    "pike",
    "eel",
    "crab",
    "seal",
    "ray",
    "text",
    "other",
]
KIND_NAME = r"^[a-z0-9][a-z0-9_-]{0,39}$"
KindName = Annotated[str, Field(pattern=KIND_NAME)]
"""A kind of a newer version of the log: kept as it is, and shown as "Other"."""
MapEdgeStyle = Literal["line", "jump", "unsurveyed", "route"]
MapAreaKind = Literal[
    "outline",
    "depth",
    "shallows",
    "coral",
    "sand",
    "wall",
    "wreck",
    "reeds",
    "other",
]
MapLineKind = Literal["shoreline", "depth", "path", "wall", "pipe", "line"]


def _optional(schema: dict[str, Any], model: type[Any]) -> None:
    """Say in the JSON schema of the output that the late fields can be missing."""
    late = [name for name in schema.get("required", []) if name not in model.late_fields]
    if "required" in schema:
        schema["required"] = late


class LateFields(ApiModel):
    """A thing on a map with fields that came after version 3 was in use.

    Those are only written when they are set, so a map without them stays the same file.
    """

    model_config = ConfigDict(json_schema_extra=_optional)
    late_fields: ClassVar[frozenset[str]] = frozenset({"label_dx", "label_dy"})

    # No return type: pydantic would take it for the schema of the output.
    @model_serializer(mode="wrap")
    def _leave_out_unset(self, handler: SerializerFunctionWrapHandler):  # type: ignore[no-untyped-def]
        written = handler(self)
        return {k: v for k, v in written.items() if v is not None or k not in self.late_fields}


class MapNode(LateFields):
    """A station or object on a site map.

    ``turn`` is how many degrees an object is turned clockwise on the drawing (without it the
    sign stays upright) and ``size`` its longest side in metres.
    """

    late_fields = LateFields.late_fields | {"turn", "size"}

    id: str = Field(min_length=1, max_length=40)
    x: Metres
    y: Metres
    type: MapNodeType = "station"
    label: str = Field(default="", max_length=80)
    depth: Metres | None = None
    object_kind: MapObjectKind | KindName | None = None
    left: float | None = Field(default=None, ge=0, le=MAX_METRES)
    right: float | None = Field(default=None, ge=0, le=MAX_METRES)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    turn: float | None = Field(default=None, ge=0, lt=360)
    size: float | None = Field(default=None, gt=0, le=MAX_METRES)
    label_dx: Metres | None = None
    label_dy: Metres | None = None


class MapEdge(ApiModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from", min_length=1, max_length=40)
    to: str = Field(min_length=1, max_length=40)
    distance: Metres | None = None
    azimuth: float | None = Field(default=None, ge=0, lt=360)
    note: str = Field(default="", max_length=120)
    style: MapEdgeStyle = "line"


class MapPoint(ApiModel):
    x: Metres
    y: Metres


class MapArea(LateFields):
    """A closed shape: the shore, a depth band, coral, sand or a wreck footprint."""

    id: str = Field(min_length=1, max_length=40)
    kind: MapAreaKind = "outline"
    label: str = Field(default="", max_length=80)
    depth: Metres | None = None
    points: list[MapPoint] = Field(default_factory=list, max_length=500, fail_fast=True)
    label_dx: Metres | None = None
    label_dy: Metres | None = None


class MapLine(LateFields):
    """An open or closed polyline: a shoreline, a depth contour, a dive path, a wall.

    ``on`` holds, per point, the id of the object or station the point is tied to, or null; the
    editor moves the point along. ``points`` always has the place itself.
    """

    late_fields = LateFields.late_fields | {"on"}

    id: str = Field(min_length=1, max_length=40)
    kind: MapLineKind = "path"
    label: str = Field(default="", max_length=80)
    depth: Metres | None = None
    closed: bool = False
    points: list[MapPoint] = Field(default_factory=list, max_length=1000, fail_fast=True)
    on: list[Annotated[str, Field(max_length=40)] | None] | None = Field(
        default=None, max_length=1000, fail_fast=True
    )
    label_dx: Metres | None = None
    label_dy: Metres | None = None


class MapOrigin(ApiModel):
    """Where (0, 0) of the drawing sits on the earth."""

    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class MapUnderlay(ApiModel):
    """A map shown beneath the canvas while drawing; never part of the rendered result."""

    ref: str = Field(min_length=1, max_length=200)
    scale: float = Field(default=1, gt=0, le=MAX_METRES)
    dx: Metres = 0
    dy: Metres = 0
    rotation: float = Field(default=0, ge=-360, le=360)
    opacity: float = Field(default=0.5, ge=0, le=1)


class SiteMap(ApiModel):
    """One drawing for a site."""

    version: int = 3
    kind: MapKind = "stickmap"
    title: str = Field(default="", max_length=120)
    north: float = Field(default=0, ge=0, lt=360)
    to_scale: bool = True
    nodes: list[MapNode] = Field(default_factory=list, max_length=2000, fail_fast=True)
    edges: list[MapEdge] = Field(default_factory=list, max_length=4000, fail_fast=True)
    areas: list[MapArea] = Field(default_factory=list, max_length=200, fail_fast=True)
    lines: list[MapLine] = Field(default_factory=list, max_length=400, fail_fast=True)
    notes: str = Field(default="", max_length=2000)
    origin: MapOrigin | None = None
    underlay: MapUnderlay | None = None


class MapEdgeRef(ApiModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from", min_length=1, max_length=40)
    to: str = Field(min_length=1, max_length=40)


LOCATOR = "locator"
"""The ``map_id`` of an overlay drawn on the locator map of a site without a drawn map."""


def _plainly_written(schema: CoreSchema) -> CoreSchema:
    """The schema without the model's own serialiser, which says nothing about the fields."""
    plain = {k: v for k, v in schema.items() if k != "serialization"}
    if plain["type"] != "model" and isinstance(plain.get("schema"), dict):
        plain["schema"] = _plainly_written(cast(CoreSchema, plain["schema"]))
    return cast(CoreSchema, plain)


class Sparse(ApiModel):
    """A model that leaves its fields of ``LEFT_OUT`` out of what it writes when they are unused.

    A file and an answer without them stay as they were before the fields existed.
    """

    LEFT_OUT: ClassVar[frozenset[str]] = frozenset()

    @model_serializer(mode="wrap")
    def _without_unused(self, handler: SerializerFunctionWrapHandler) -> Any:
        data = handler(self)
        unused = {k for k in self.LEFT_OUT if data.get(k) is None or data[k] is False}
        return {k: v for k, v in data.items() if k not in unused}

    @classmethod
    def __get_pydantic_json_schema__(
        cls, core_schema: CoreSchema, handler: GetJsonSchemaHandler
    ) -> JsonSchemaValue:
        """The fields as they are, with those of ``LEFT_OUT`` not required in an answer either."""
        schema = handler(_plainly_written(core_schema))
        fields = handler.resolve_ref_schema(schema)
        if "required" in fields:
            fields["required"] = [name for name in fields["required"] if name not in cls.LEFT_OUT]
            if not fields["required"]:
                del fields["required"]
        return schema


class OverlayEdgeAnchor(ApiModel):
    """A spot on the line between two stations; ``at`` runs from 0 at ``from`` to 1 at ``to``."""

    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from", min_length=1, max_length=40)
    to: str = Field(min_length=1, max_length=40)
    at: float = Field(ge=0, le=1)


OverlayOn = Annotated[list[Annotated[str, Field(min_length=1, max_length=40)]], Field(max_length=8)]


class OverlayAnchor(Sparse):
    """What a point of an overlay hangs on: a station, a line, or for a loose one nothing.

    ``on`` names the objects and lines a loose point was tapped on.
    """

    LEFT_OUT = frozenset({"node", "edge", "on"})

    node: str | None = Field(default=None, min_length=1, max_length=40)
    edge: OverlayEdgeAnchor | None = Field(default=None)
    on: OverlayOn | None = Field(default=None)

    @model_validator(mode="after")
    def _one_anchor(self) -> Self:
        if sum(anchor is not None for anchor in (self.node, self.edge, self.on)) > 1:
            raise ValueError("a point has at most one of node, edge and on")
        return self


class OverlayPoint(OverlayAnchor):
    """A point of an overlay: where it was drawn, in map metres, and what it hangs on."""

    x: Metres
    y: Metres


class OverlayLeg(ApiModel):
    """A leg that is not plain swimming: the one that starts at point ``at`` of its part.

    ``kind`` is ``scooter`` or ``surface``; one this version does not know is kept.
    """

    at: int = Field(ge=0)
    kind: str = Field(min_length=1, max_length=40)


class OverlayPart(Sparse):
    """One unbroken piece of what was dived, as drawn, in swim order."""

    LEFT_OUT = frozenset({"legs", "closed"})

    id: str = Field(min_length=1, max_length=40)
    points: list[OverlayPoint] = Field(max_length=4000, fail_fast=True)
    legs: list[OverlayLeg] | None = Field(default=None, max_length=4000)
    closed: bool | None = Field(default=None)

    @model_validator(mode="after")
    def _legs_exist(self) -> Self:
        count = len(self.points) if self.closed else len(self.points) - 1
        if any(leg.at >= count for leg in self.legs or ()):
            raise ValueError("legs names a leg the part does not have")
        return self


class OverlayTurn(ApiModel):
    """Where the dive turned: a point of a part, by its place in the list."""

    part: str = Field(min_length=1, max_length=40)
    point: int = Field(ge=0)


class DiveMapPin(OverlayAnchor):
    """A note or mark at a spot; without ``kind`` it is a note.

    A ``kind`` this version does not know is kept and shown as a note.
    """

    LEFT_OUT = OverlayAnchor.LEFT_OUT | {"kind", "depth", "minute", "ref"}

    id: str = Field(min_length=1, max_length=40)
    x: Metres
    y: Metres
    note: str = Field(default="", max_length=200)
    kind: str | None = Field(default=None, min_length=1, max_length=40)
    depth: float | None = Field(default=None, ge=0, le=400)
    minute: float | None = Field(default=None, ge=0, le=24 * 60)
    ref: str | None = Field(default=None, min_length=1, max_length=80)


class DiveMapAnnotation(Sparse):
    """What one dive did on a site map.

    ``route`` follows the drawn line of a stick map, leg by leg in swim order; ``path`` is a
    free-drawn track on a site map. ``turn`` names the station, ``turn_at`` the path point,
    where the dive turned.

    With ``parts`` those hold the truth, and ``route``, ``turn``, ``path`` and ``turn_at`` are
    the nearest an older version of the log can show. ``locator`` is where (0, 0) sits for an
    overlay with ``map_id`` ``locator``, drawn on the locator map of a site; a visitor gets none
    for a site whose position is not shown.
    """

    LEFT_OUT = frozenset({"parts", "turned", "locator"})

    map_id: str = Field(min_length=1, max_length=80)
    revision: int = Field(default=1, ge=1)
    route: list[MapEdgeRef] = Field(default_factory=list, max_length=4000)
    turn: str | None = Field(default=None, max_length=40)
    pins: list[DiveMapPin] = Field(default_factory=list, max_length=200)
    path: list[MapPoint] = Field(default_factory=list, max_length=2000)
    turn_at: int | None = Field(default=None, ge=0)
    note: str = Field(default="", max_length=500)
    parts: list[OverlayPart] | None = Field(default=None, max_length=50)
    turned: OverlayTurn | None = Field(default=None)
    locator: MapOrigin | None = Field(default=None)

    @model_validator(mode="after")
    def _parts_fit(self) -> Self:
        parts = {part.id: part for part in self.parts or ()}
        if len(parts) != len(self.parts or ()):
            raise ValueError("two parts have the same id")
        if self.turned is not None:
            part = parts.get(self.turned.part)
            if part is None or self.turned.point >= len(part.points):
                raise ValueError("turned names a point that no part has")
        if self.locator is not None and self.map_id != LOCATOR:
            raise ValueError("locator goes with the map_id locator")
        return self
