"""The overlays of the dives on the maps as they are now: what follows, what needs a look.

A dive is never rewritten because its map changed. Where its overlay lies is worked out from the
overlay, the map of now and the map at the overlay's revision, which comes out of the git history
(:class:`~divelog_server.store.map_history.MapHistory`).
"""

import logging
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from divelog_server.schemas.overlay import (
    MapChangeDive,
    MapChangeOut,
    MapDiveOut,
    OldMapOut,
    OldPoint,
    OldShape,
    OldStation,
    OverlayHelp,
    PlacedOverlay,
)
from divelog_server.schemas.sitemap import (
    LOCATOR,
    DiveMapAnnotation,
    MapArea,
    MapEdgeRef,
    MapLine,
    SiteMap,
)
from divelog_server.services.overlay_place import UNKNOWN, Drawing, place_overlay
from divelog_server.store.models import DiveRecord, SiteMapRecord, prepend_change
from divelog_server.store.store import Store

logger = logging.getLogger(__name__)

MAP_GONE = "The map of this dive is not there any more."


@dataclass(frozen=True)
class Standing:
    """How the overlay of a dive stands on its map.

    ``shown`` is the map the overlay belongs on: the one of now, or the old one when the map was
    drawn anew; None without a map. ``placed`` is None when the map is gone.
    """

    annotation: DiveMapAnnotation
    help: OverlayHelp
    shown: SiteMapRecord | None
    placed: PlacedOverlay | None


def annotation_of(dive: DiveRecord) -> DiveMapAnnotation | None:
    """The overlay of a dive as stored; None without one, or when the file has it broken."""
    if not dive.map_annotation:
        return None
    try:
        return DiveMapAnnotation.model_validate(dive.map_annotation)
    except ValidationError as exc:
        logger.warning("dive #%d: its overlay cannot be read: %s", dive.number, exc)
        return None


def standing(store: Store, dive: DiveRecord) -> Standing | None:
    """How the overlay of ``dive`` stands; None for a dive without one.

    Kept until the dive or the map is another record.
    """
    if not dive.map_annotation:
        return None
    current = store.maps.get(str(dive.map_annotation.get("map_id")))
    kept = store.overlays.get(dive.number)
    if kept is not None and kept[0] is dive and kept[1] is current:
        found: Standing | None = kept[2]
        return found
    annotation = annotation_of(dive)
    found = _work_out(store, annotation, current) if annotation else None
    store.overlays[dive.number] = (dive, current, found)
    return found


def needs_look(store: Store, dive: DiveRecord) -> bool:
    """Whether someone should look at the overlay of ``dive`` after its map changed."""
    found = standing(store, dive)
    return found is not None and found.help.state == "look"


def map_dives(store: Store, map_id: str) -> list[DiveRecord]:
    """The dives with an overlay on a map, by number."""
    dives = (store.dives[number] for number in store.sorted_numbers)
    return [d for d in dives if d.map_annotation and d.map_annotation.get("map_id") == map_id]


def looks_per_map(store: Store, site_id: str) -> Counter[str]:
    """How many dives at a site need a look, per map."""
    dives = (store.dives[number] for number in store.dives_by_site.get(site_id, ()))
    return Counter(
        str(d.map_annotation["map_id"]) for d in dives if d.map_annotation and needs_look(store, d)
    )


def map_dive_out(store: Store, dive: DiveRecord) -> MapDiveOut:
    """A dive in the list of the dives on a map."""
    found = standing(store, dive)
    return MapDiveOut(
        number=dive.number,
        title=dive.title,
        date=dive.date,
        visibility=dive.visibility,
        state=found.help.state if found else "as-drawn",
        reason=found.help.reason if found else "",
    )


def shown_annotation(store: Store, dive: DiveRecord, owner: bool) -> DiveMapAnnotation | None:
    """The overlay as the viewer gets it.

    The locator map's origin is the position of the site, so visitors get none for a
    ``region_only`` site; nor do they get the id of a photo that is not public.
    """
    found = standing(store, dive)
    if found is None or owner:
        return found.annotation if found else None
    annotation = found.annotation
    changes: dict[str, Any] = {}
    site = store.sites.get(dive.site) if dive.site else None
    if annotation.locator and (site is None or site.location_visibility == "region_only"):
        changes["locator"] = None
    hidden = {media.id for media in dive.media if not media.public}
    if any(pin.ref in hidden for pin in annotation.pins if pin.ref):
        changes["pins"] = [
            pin.model_copy(update={"ref": None}) if pin.ref in hidden else pin
            for pin in annotation.pins
        ]
    return annotation.model_copy(update=changes) if changes else annotation


def change_of_map(
    store: Store, current: SiteMapRecord, data: SiteMap, renamed: Mapping[str, str]
) -> MapChangeOut:
    """What saving ``data`` over ``current`` does to the overlays on it; nothing is saved."""
    names = {**current.renamed_nodes, **renamed}
    coming = Drawing.of(data, current.revision + 1, names)
    dives: list[MapChangeDive] = []
    for dive in map_dives(store, current.id):
        found = standing(store, dive)
        if found is None or found.placed is None:
            continue
        after = place_overlay(coming, found.annotation, _drawn_on(store, found.annotation, current))
        dives.append(
            MapChangeDive(
                number=dive.number,
                title=dive.title,
                date=dive.date,
                visibility=dive.visibility,
                state=after.state,
                reason=after.reason,
                before=found.placed,
                after=after,
            )
        )
    dives.sort(key=lambda d: (d.state != "look", d.number))
    look = sum(d.state == "look" for d in dives)
    return MapChangeOut(follow=len(dives) - look, look=look, dives=dives)


def brought_back(
    record: SiteMapRecord, old: SiteMapRecord, author: str | None
) -> SiteMapRecord | None:
    """``record`` with the drawing of ``old``, as its next revision; None when that is the same.

    A station that has its old id again is no longer renamed: the overlays drawn while it had
    the later id follow it back.
    """
    drawing = set(SiteMap.model_fields)
    data = old.model_dump(by_alias=True, include=drawing)
    if record.model_dump(by_alias=True, include=drawing) == data:
        return None
    nodes = {n.id for n in old.nodes}
    names = {was: now for was, now in record.renamed_nodes.items() if was not in nodes}
    names |= {
        now: was
        for was, now in record.renamed_nodes.items()
        if was in nodes and now not in nodes and now not in names
    }
    revision, changelog = prepend_change(
        record.revision, record.changelog, f"Brought back version {old.revision}", author
    )
    return SiteMapRecord.model_validate(
        {
            **record.model_dump(by_alias=True),
            **data,
            "revision": revision,
            "changelog": changelog,
            "renamed_nodes": names,
            "retired_nodes": [node for node in record.retired_nodes if node not in nodes],
        }
    )


def _drawn_on(store: Store, annotation: DiveMapAnnotation, current: SiteMapRecord) -> Drawing:
    """The whole map at the revision of an overlay."""
    old = _old_record(store, annotation, current)
    return Drawing.of(old) if old else UNKNOWN


def _old_record(
    store: Store, annotation: DiveMapAnnotation, current: SiteMapRecord
) -> SiteMapRecord | None:
    if annotation.revision >= current.revision:
        return current
    return store.map_at(current, annotation.revision)


def _work_out(
    store: Store, annotation: DiveMapAnnotation, current: SiteMapRecord | None
) -> Standing:
    if annotation.map_id == LOCATOR:
        placed = place_overlay(Drawing(), annotation)
        return Standing(annotation, OverlayHelp(state="as-drawn"), None, placed)
    if current is None:
        return Standing(annotation, OverlayHelp(state="look", reason=MAP_GONE), None, None)
    now = Drawing.of(current, current.revision, current.renamed_nodes)
    if annotation.revision >= current.revision:
        placed = place_overlay(now, annotation)
        state = OverlayHelp(state=placed.state, reason=placed.reason)
        return Standing(annotation, state, current, placed)
    old = _old_record(store, annotation, current)
    placed = place_overlay(now, annotation, Drawing.of(old) if old else UNKNOWN)
    if placed.code == "anew" and (old or annotation.parts):
        state = OverlayHelp(state="look", reason=placed.reason, old_map=True)
        return Standing(annotation, state, old, placed)
    was = old_map_for(annotation, old, current)
    state = OverlayHelp(state=placed.state, reason=placed.reason, was=was)
    return Standing(annotation, state, current, placed)


def _hangs_on(annotation: DiveMapAnnotation) -> tuple[set[str], set[str]]:
    """The stations an overlay uses, and the things its loose points were tapped on."""
    nodes = {end for leg in annotation.route for end in (leg.from_, leg.to)}
    nodes |= {annotation.turn} if annotation.turn else set()
    things: set[str] = set()
    points = [point for part in annotation.parts or () for point in part.points]
    for point in (*points, *annotation.pins):
        if point.node:
            nodes.add(point.node)
        if point.edge:
            nodes |= {point.edge.from_, point.edge.to}
        things.update(point.on or ())
    return nodes, things


def old_map_for(
    annotation: DiveMapAnnotation, old: SiteMapRecord | None, current: SiteMapRecord
) -> OldMapOut:
    """What the kit needs of an old map to place an overlay the way the whole map would.

    The stations both maps have, those the overlay used, and past a removed one the stations up
    to the first that is still there. No names, depths or notes: what was taken off a map stays
    off it.
    """
    if old is None:
        return OldMapOut(known=False, renamed=current.renamed_nodes)
    stations = {n.id for n in current.nodes}
    names = current.renamed_nodes

    def there(node: str) -> bool:
        seen: set[str] = set()
        while node not in stations and node in names and node not in seen:
            seen.add(node)
            node = names[node]
        return node in stations

    beside: dict[str, list[str]] = {}
    for edge in old.edges:
        beside.setdefault(edge.from_, []).append(edge.to)
        beside.setdefault(edge.to, []).append(edge.from_)
    used, things = _hangs_on(annotation)
    kept = {n.id for n in old.nodes if there(n.id)}
    gone: set[str] = set()
    pending = [node for node in used | things if not there(node)]
    while pending:
        node = pending.pop()
        if node in gone:
            continue
        gone.add(node)
        if len(beside.get(node, ())) <= 2:
            pending += [other for other in beside.get(node, ()) if not there(other)]
    kept |= gone
    few = sum(there(n.id) for n in old.nodes) < 3

    def shapes(then: list[MapLine] | list[MapArea], now: set[str]) -> list[OldShape]:
        return [
            OldShape(
                id=shape.id,
                points=[OldPoint(x=p.x, y=p.y) for p in shape.points]
                if few or shape.id in things
                else [],
            )
            for shape in then
            if shape.id in now
        ]

    return OldMapOut(
        size=len(old.nodes) + len(old.lines) + len(old.areas),
        renamed=names,
        nodes=[OldStation(id=n.id, x=n.x, y=n.y) for n in old.nodes if n.id in kept],
        edges=[
            MapEdgeRef.model_validate({"from": e.from_, "to": e.to})
            for e in old.edges
            if (e.from_ in kept and e.to in kept) or e.from_ in gone or e.to in gone
        ],
        lines=shapes(old.lines, {s.id for s in current.lines}),
        areas=shapes(old.areas, {s.id for s in current.areas}),
    )
