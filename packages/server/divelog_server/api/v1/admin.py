"""Owner-only endpoints behind the session cookie: everything that writes."""

import asyncio
import contextlib
import logging
import re
import unicodedata
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from functools import partial
from typing import IO, Annotated, Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import FileResponse, JSONResponse

from divelog_server.api.v1.public import region_out
from divelog_server.core.body_limit import over_upload_limit
from divelog_server.core.config import get_settings
from divelog_server.core.deps import StateDep, StoreDep, require_owner
from divelog_server.core.work_folder import DISK_TROUBLE, is_disk_trouble
from divelog_server.importers.dive_match import Choice, match_dive, parse_choices
from divelog_server.importers.shearwater import ShearwaterDive, parse_shearwater
from divelog_server.importers.shearwater_cloud import CloudDive, open_export
from divelog_server.importers.site_match import MATCH_RADIUS_M, match_site
from divelog_server.importers.subsurface import DraftDive, gas_for, parse_subsurface
from divelog_server.schemas.admin import (
    AdminDivePage,
    DiveSort,
    DivesPublishIn,
    DivesPublishOut,
    DiveTemplateOut,
    MarkdownPreviewIn,
    MarkdownPreviewOut,
    NearbySitesOut,
    SiteFieldsOut,
    SiteMapDraft,
    SiteMapSeedIn,
    SiteMapSeedOut,
)
from divelog_server.schemas.dive import (
    AdminDiveListItem,
    AttachmentOut,
    AttachmentPatch,
    DiveAdminOut,
    DiveIn,
    DiveOverlayIn,
    DivePatch,
    ImportDiveOut,
    ImportMatchDive,
    ImportMatchOut,
    ImportRecordOut,
    ImportResult,
    ImportSiteOut,
    NextDiveNumber,
    PersonIn,
    PersonPrivate,
    RegionIn,
    RegionOut,
    RepoStatus,
    SiteIn,
    SiteMapIn,
    SiteMapOut,
    SiteOut,
    SitePatch,
    TripIn,
    TripOut,
)
from divelog_server.schemas.gear import GearItemIn, GearItemOut, GearSetupIn, GearSetupOut
from divelog_server.schemas.overlay import (
    MapChangeOut,
    MapDiveOut,
    MapInUseOut,
    MapVersionOut,
)
from divelog_server.schemas.signing import SignLinkOut, SignRequestsIn, SignRequestsOut
from divelog_server.schemas.sitemap import SiteMap
from divelog_server.services import admin_views, cloud_import, computer_import, overlays, signing
from divelog_server.services import buddy_notes as notes_service
from divelog_server.services import dives as dive_service
from divelog_server.services.images import (
    IMAGE_MIMES,
    NoRoomForPhoto,
    PhotoTooLarge,
    ProcessedImage,
    image_format,
    mapped,
    process_image,
    run_photo_job,
)
from divelog_server.services.markdown import render
from divelog_server.services.overpass import OverpassClient, OverpassError, get_overpass_client
from divelog_server.services.storage import (
    COMMONS_PREFIX,
    Content,
    Storage,
    file_headers,
    get_storage,
    media_url,
    variant_key,
)
from divelog_server.store.countries import COUNTRIES
from divelog_server.store.log_repo import ChangedError, FileTakenError, Gear, Seen
from divelog_server.store.models import (
    DiveRecord,
    GearItemRecord,
    GearSetupRecord,
    ImportRecord,
    MediaRef,
    PersonRecord,
    RegionRecord,
    SiteMapRecord,
    SiteRecord,
    TankRecord,
    TripRecord,
    prepend_change,
)
from divelog_server.store.overlay import (
    ADDITIVE_FIELDS,
    OBJECTIVE_FIELDS,
    PERSONAL_FIELDS,
    PREFERENCE_FIELDS,
)
from divelog_server.store.slug import SITE_ID, UNKNOWN_COUNTRY, site_id_for
from divelog_server.store.sources import PERSONAL_MAP_ID
from divelog_server.store.state import AuthState
from divelog_server.store.store import MapInUseError, NothingToPinError, SiteIdTakenError, Store
from divelog_server.store.trips import Trip
from divelog_server.tools.sitemap_osm import RADIUS, starter_map

logger = logging.getLogger(__name__)

router = APIRouter(dependencies=[Depends(require_owner)])

PRIVATE_KINDS = frozenset({"scan", "map"})

MediaOwner = DiveRecord | SiteRecord | PersonRecord | GearItemRecord


def slugify(value: str, sep: str = "-") -> str:
    ascii_value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", sep, ascii_value.lower()).strip(sep)
    return slug or uuid4().hex[:8]


# ── Dives ───────────────────────────────────────────────────────────────────


@router.get("/dives", response_model=list[AdminDiveListItem])
async def admin_list_dives(store: StoreDep) -> list[AdminDiveListItem]:
    """Every dive, newest first, as list rows; ``GET /dives/{number}`` has the full record."""
    dives = sorted(store.dives.values(), key=lambda d: (d.date, d.number), reverse=True)
    return [dive_service.admin_list_item(store, d) for d in dives]


@router.get("/dives/next-number", response_model=NextDiveNumber)
async def admin_next_number(store: StoreDep) -> NextDiveNumber:
    return NextDiveNumber(number=store.next_dive_number())


@router.post("/dives", response_model=DiveAdminOut, status_code=status.HTTP_201_CREATED)
async def admin_create_dive(body: DiveIn, store: StoreDep, state: StateDep) -> DiveAdminOut:
    def build() -> DiveRecord:
        if body.number in store.dives:
            raise HTTPException(status_code=409, detail=f"Dive #{body.number} already exists")
        return _apply_dive(store, None, body)

    record = await store.add_dive(build, lambda dive: f"Add dive #{dive.number}")
    return _admin_out(store, state, record)


@router.get("/dives/template", response_model=DiveTemplateOut)
async def admin_dive_template(
    store: StoreDep,
    site: str | None = None,
    date: date | None = None,
    before: Annotated[int | None, Query(ge=1)] = None,
) -> DiveTemplateOut:
    """What the new-dive form starts from: previous dive, last dive at the site, recents.

    ``date`` defaults to today; only dives on or before it count. ``before`` (a dive number)
    further limits the previous dive to dives logged before that one, so an existing dive
    (a draft under review) gets an earlier dive of its own day. An unknown ``site`` gives
    no ``at_site``.
    """
    return admin_views.dive_template(
        store, site or None, date or datetime.now().date(), before=before
    )


@router.get("/dives/page", response_model=AdminDivePage)
async def admin_dive_page(
    store: StoreDep,
    state: StateDep,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=1000)] = 100,
    status: Literal["public", "private", "draft"] | None = None,
    q: Annotated[str, Query(max_length=200)] = "",
    sort: DiveSort = "date",
    asc: bool = False,
    site: Annotated[str | None, Query(max_length=200)] = None,
) -> AdminDivePage:
    """One page of the dive list, filtered by publish state, site and search words, and sorted.

    ``q`` matches a dive number (``650`` or ``#650``), or the title, the site's names or a
    buddy's names; every word must match. ``site`` keeps the dives at that site id. Newest
    first unless ``sort``/``asc`` say otherwise.
    """
    return admin_views.dive_page(
        store, offset, limit, status, q, sort, asc, site=site or None, state=state
    )


@router.post("/dives/publish", response_model=DivesPublishOut)
async def admin_publish_dives(body: DivesPublishIn, store: StoreDep) -> DivesPublishOut:
    """Make the listed drafts public in one commit; other dives are left as they are."""

    def publish(dive: DiveRecord) -> DiveRecord | None:
        if dive.visibility != "draft":
            return None
        dive.visibility = "public"
        return dive

    def message(dives: list[DiveRecord]) -> str:
        numbers = ", ".join(f"#{d.number}" for d in dives)
        return f"Publish {_count(len(dives), 'dive')}: {numbers}"

    numbers = list(dict.fromkeys(body.numbers))
    published = [d.number for d in await store.update_dives(numbers, publish, message)]
    return DivesPublishOut(
        published=published, unchanged=[n for n in numbers if n not in published]
    )


@router.get("/dives/{number}", response_model=DiveAdminOut)
async def admin_get_dive(number: int, store: StoreDep, state: StateDep) -> DiveAdminOut:
    return _admin_out(store, state, _dive_or_404(store, number))


@router.put("/dives/{number}", response_model=DiveAdminOut)
async def admin_update_dive(
    number: int, body: DiveIn, store: StoreDep, state: StateDep
) -> DiveAdminOut:
    """Replace a dive with the form's fields, over the dive as stored at the moment of writing.

    Attachments come from the stored dive, so a photo uploaded while the form was open stays.
    A ``cover_attachment_id`` that names none of the dive's attachments keeps the stored cover.
    ``buddy_notes`` None keeps the notes; a list keeps the notes it names, with their
    ``public``, and deletes the rest. Sign invites follow a new number; a buddy taken off the
    dive loses theirs.
    """
    before: list[DiveRecord] = []

    def change(dive: DiveRecord) -> DiveRecord:
        before.append(dive.model_copy(deep=True))
        if body.number != number and body.number in store.dives:
            raise HTTPException(status_code=409, detail=f"Dive #{body.number} already exists")
        record = _apply_dive(store, dive, body)
        if record.cover is not None and all(m.id != record.cover for m in record.media):
            logger.warning("dive #%d: cover %s is not one of its attachments", number, record.cover)
            record.cover = dive.cover
        return record

    record = await _update_dive(store, number, change, f"Update dive #{body.number}")
    await signing.follow_dive(state, before[0], record)
    return _admin_out(store, state, record)


@router.delete("/dives/{number}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_dive(number: int, store: StoreDep, state: StateDep) -> None:
    """Delete a dive, its files no other record uses, and the invites to sign it."""
    _dive_or_404(store, number)
    try:
        dive = await store.delete_dive(number, f"Delete dive #{number}")
    except KeyError:
        raise HTTPException(status_code=404, detail="Dive not found") from None
    await signing.follow_dive(state, dive, None)
    await _delete_unused(store, dive.media)


@router.patch("/dives/{number}", response_model=DiveAdminOut)
async def admin_patch_dive(
    number: int, body: DivePatch, store: StoreDep, state: StateDep
) -> DiveAdminOut:
    """Change the fields that live outside the dive form, leaving everything else as stored.

    Only the fields present in the body are written; ``cover_attachment_id`` must name one of
    the dive's attachments, or be ``null`` for no cover.
    """
    dive = _dive_or_404(store, number)
    if "cover_attachment_id" not in body.model_fields_set:
        return _admin_out(store, state, dive)
    cover = body.cover_attachment_id

    def change(dive: DiveRecord) -> DiveRecord:
        if cover is not None and all(m.id != cover for m in dive.media):
            raise HTTPException(status_code=422, detail=f"Dive #{number} has no attachment {cover}")
        dive.cover = cover
        return dive

    saved = await _update_dive(store, number, change, f"Set cover of dive #{number}")
    return _admin_out(store, state, saved)


@router.put("/dives/{number}/map-annotation", response_model=DiveAdminOut)
async def admin_save_overlay(
    number: int, body: DiveOverlayIn, store: StoreDep, state: StateDep
) -> DiveAdminOut:
    """Save only the overlay of a dive; the rest of its file stays as it is, byte for byte."""

    def change(dive: DiveRecord) -> dict[str, Any] | None:
        try:
            return dive_service.clean_annotation(
                store, body.map_annotation, dive.site, dive.map_annotation, dive.site
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    done = "Draw" if body.map_annotation else "Remove"
    try:
        saved = await store.update_overlay(number, change, f"{done} the overlay of dive #{number}")
    except KeyError:
        raise HTTPException(status_code=404, detail="Dive not found") from None
    return _admin_out(store, state, saved)


@router.post("/dives/{number}/sign-requests", response_model=SignRequestsOut)
async def admin_request_signatures(
    number: int, body: SignRequestsIn, store: StoreDep, state: StateDep
) -> SignRequestsOut:
    """Mail the dive's buddies a one-time link to sign it.

    Without ``resend`` only buddies with an e-mail who were never asked for this dive and
    left no note are mailed (every buddy when ``people`` is null), so saving again mails
    only a newly added buddy. ``resend`` mails the named ``people`` a new link and kills the
    old one; a buddy who signed is never mailed again. A draft is refused with 422; a mail
    that cannot be sent gives 502 and leaves that buddy's invite as it was.
    """
    dive = _dive_or_404(store, number)
    try:
        return await signing.request_signatures(store, state, dive, body.people, body.resend)
    except signing.DraftDive as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except signing.MailFailed as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/dives/{number}/sign-requests/{person}/link", response_model=SignLinkOut)
async def admin_take_sign_link(
    number: int, person: str, store: StoreDep, state: StateDep, response: Response
) -> SignLinkOut:
    """A new sign link for the buddy with slug ``person``, to pass on by hand; mails nobody.

    It takes the place of an earlier link, which stops working. A draft is refused with 422,
    a buddy who signed already with 409.
    """
    response.headers["Cache-Control"] = "no-store"
    dive = _dive_or_404(store, number)
    buddy = _buddy_or_404(store, dive, person)
    try:
        return await signing.take_link(store, state, dive, buddy)
    except signing.DraftDive as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except signing.AlreadySigned as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@router.delete("/dives/{number}/sign-requests/{person}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_withdraw_sign_request(
    number: int, person: str, store: StoreDep, state: StateDep
) -> None:
    """Withdraw the invite of the buddy with slug ``person``; its link stops working."""
    buddy = _buddy_or_404(store, _dive_or_404(store, number), person)
    if not await signing.withdraw(state, number, buddy.id):
        raise HTTPException(status_code=404, detail=f"{buddy.first_name} was not asked")


@router.delete("/dives/{number}/buddy-notes/{person}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_buddy_note(number: int, person: str, store: StoreDep) -> None:
    """Delete the note of the buddy with slug ``person``."""
    buddy = _buddy_or_404(store, _dive_or_404(store, number), person)

    def change(dive: DiveRecord) -> DiveRecord:
        if notes_service.note_of(dive, buddy.id) is None:
            raise HTTPException(status_code=404, detail=f"{buddy.first_name} left no note")
        dive.buddy_notes = [n for n in dive.buddy_notes if n.person != buddy.id]
        return dive

    await _update_dive(store, number, change, f"Delete {buddy.first_name}'s note on dive #{number}")


def _admin_out(store: Store, state: AuthState, dive: DiveRecord) -> DiveAdminOut:
    return dive_service.dive_admin_out(store, dive, signing.dive_invites(state, dive))


def _buddy_or_404(store: Store, dive: DiveRecord, person: str) -> PersonRecord:
    buddy = notes_service.dive_person(store, dive, person)
    if buddy is None:
        raise HTTPException(status_code=404, detail=f"{person} is not on dive #{dive.number}")
    return buddy


def _apply_dive(store: Store, dive: DiveRecord | None, body: DiveIn) -> DiveRecord:
    try:
        return dive_service.apply_dive_in(store, dive, body)
    except (dive_service.AnnotationError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _dive_or_404(store: Store, number: int) -> DiveRecord:
    dive = store.dives.get(number)
    if dive is None:
        raise HTTPException(status_code=404, detail="Dive not found")
    return dive


async def _update_dive(
    store: Store, number: int, change: Callable[[DiveRecord], DiveRecord], message: str
) -> DiveRecord:
    """:meth:`Store.update_dive`, with a dive that is gone answered as 404."""
    try:
        return await store.update_dive(number, change, message)
    except KeyError:
        raise HTTPException(status_code=404, detail="Dive not found") from None


# ── Attachments ─────────────────────────────────────────────────────────────


@router.post(
    "/dives/{number}/attachments",
    response_model=AttachmentOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_upload_attachment(
    number: int,
    store: StoreDep,
    file: UploadFile = File(...),
    kind: str = "photo",
    public: bool | None = None,
) -> AttachmentOut:
    """Store a file and attach it to a dive; the first photo becomes the cover.

    Photos are recognised by their bytes, whatever type was declared. Without ``public`` a
    photo is public unless it is a scan or a map; a file that is not a photo is private.
    """
    seen = store.seen(_dive_or_404(store, number))
    media = await _store_upload(file, kind, public, image_public=kind not in PRIVATE_KINDS)

    def change(dive: DiveRecord) -> DiveRecord:
        media.sort = len(dive.media)
        dive.media.append(media)
        if kind == "photo" and dive.cover is None:
            dive.cover = media.id
        return dive

    try:
        await store.update_dive(number, change, f"Attach {kind} to dive #{number}", seen=seen)
    except KeyError:
        await _delete_unused(store, [media])
        raise HTTPException(status_code=404, detail="Dive not found") from None
    except Exception:
        await _delete_unused(store, [media])
        raise
    return dive_service.attachment_out(media)


@router.post(
    "/sites/{site_id}/attachments",
    response_model=AttachmentOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_upload_site_attachment(
    site_id: str,
    store: StoreDep,
    file: UploadFile = File(...),
    kind: str = "photo",
    public: bool | None = None,
) -> AttachmentOut:
    """Store a file and attach it to a site; without ``public`` a photo is public, a map is not."""
    seen = store.seen(_site_or_404(store, site_id))
    media = await _store_upload(file, kind, public, image_public=kind not in PRIVATE_KINDS)

    def change(site: SiteRecord) -> SiteRecord:
        media.sort = len(site.media)
        site.media.append(media)
        return site

    try:
        await store.update_site(site_id, change, f"Attach {kind} to site {site_id}", seen=seen)
    except KeyError:
        await _delete_unused(store, [media])
        raise HTTPException(status_code=404, detail="Site not found") from None
    except Exception:
        await _delete_unused(store, [media])
        raise
    return dive_service.attachment_out(media)


@router.put("/sites/{site_id}/attachments/order", response_model=list[AttachmentOut])
async def admin_order_site_attachments(
    site_id: str, body: list[str], store: StoreDep
) -> list[AttachmentOut]:
    """Put a site's attachments in the order of the ids given, in one commit.

    Unknown ids are ignored; attachments left out keep their relative order after the listed
    ones.
    """
    _site_or_404(store, site_id)

    def change(site: SiteRecord) -> SiteRecord:
        site.media = _in_order(site.media, body)
        return site

    try:
        saved = await store.update_site(site_id, change, f"Reorder attachments of site {site_id}")
    except KeyError:
        raise HTTPException(status_code=404, detail="Site not found") from None
    return [dive_service.attachment_out(m) for m in sorted(saved.media, key=lambda m: m.sort)]


@router.post(
    "/people/{person_id}/avatar",
    response_model=AttachmentOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_upload_avatar(
    person_id: str, store: StoreDep, file: UploadFile = File(...)
) -> AttachmentOut:
    seen = store.seen(_person_or_404(store, person_id))
    media = await _store_upload(file, "avatar", True, image_only=True)
    old: list[MediaRef] = []

    def change(person: PersonRecord) -> PersonRecord:
        old.extend(m for m in person.media if m.kind == "avatar")
        person.media = [*(m for m in person.media if m.kind != "avatar"), media]
        person.avatar = media.id
        return person

    try:
        await store.update_person(person_id, change, f"Set avatar for {person_id}", seen=seen)
    except KeyError:
        await _delete_unused(store, [media])
        raise HTTPException(status_code=404, detail="Person not found") from None
    except Exception:
        await _delete_unused(store, [media])
        raise
    await _delete_unused(store, old)
    return dive_service.attachment_out(media)


@router.post(
    "/gear/items/{item_id}/photo",
    response_model=AttachmentOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_upload_gear_photo(
    item_id: str, store: StoreDep, file: UploadFile = File(...)
) -> AttachmentOut:
    item = store.gear_items.get(item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Gear item not found")
    media = await _store_upload(file, "photo", True, image_only=True)
    old: list[MediaRef] = []

    def change(gear: Gear) -> None:
        old.extend(gear.items[item_id].media)
        gear.items[item_id].media = [media]

    try:
        await store.update_gear(change, f"Set photo for gear item {item_id}")
    except KeyError:
        await _delete_unused(store, [media])
        raise HTTPException(status_code=404, detail="Gear item not found") from None
    except Exception:
        await _delete_unused(store, [media])
        raise
    await _delete_unused(store, old)
    return dive_service.attachment_out(media)


@router.put("/dives/{number}/attachments/order", response_model=list[AttachmentOut])
async def admin_order_attachments(
    number: int, body: list[str], store: StoreDep
) -> list[AttachmentOut]:
    """Put a dive's attachments in the order of the ids given, in one commit.

    Unknown ids are ignored; attachments left out keep their relative order after the listed
    ones.
    """
    _dive_or_404(store, number)

    def change(dive: DiveRecord) -> DiveRecord:
        _in_order(dive.media, body)
        return dive

    saved = await _update_dive(store, number, change, f"Reorder attachments of dive #{number}")
    return [dive_service.attachment_out(m) for m in sorted(saved.media, key=lambda m: m.sort)]


def _in_order(media: list[MediaRef], ids: list[str]) -> list[MediaRef]:
    """Renumber ``sort`` to follow ``ids``; the unlisted keep their order after the listed."""
    position = {media_id: i for i, media_id in enumerate(ids)}
    current = sorted(media, key=lambda m: m.sort)
    ordered = sorted(current, key=lambda m: position.get(m.id, len(ids)))
    for i, item in enumerate(ordered):
        item.sort = i
    return ordered


CREDIT_FIELDS = ("licence", "author", "source")


@router.patch("/attachments/{media_id}", response_model=AttachmentOut)
async def admin_patch_attachment(
    media_id: str, body: AttachmentPatch, store: StoreDep
) -> AttachmentOut:
    """Change caption, credit, kind, order, visibility or the licence, author and source."""
    owner = _media_or_404(store, media_id)[0]

    def change(record: MediaOwner) -> None:
        _patch_media(_own_media_or_404(record, media_id), body)

    message = f"Update attachment on {owner[0]} {owner[1]}"
    saved = await _update_owner(store, owner, change, message)
    return dive_service.attachment_out(_own_media_or_404(saved, media_id))


def _patch_media(media: MediaRef, body: AttachmentPatch) -> None:
    for key, value in body.model_dump(exclude_none=True).items():
        if key in CREDIT_FIELDS:
            value = value.strip() or None
        setattr(media, key, value)


def _own_media_or_404(record: MediaOwner, media_id: str) -> MediaRef:
    media = next((m for m in record.media if m.id == media_id), None)
    if media is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    return media


@router.delete("/attachments/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_attachment(media_id: str, store: StoreDep) -> None:
    owner, media = _media_or_404(store, media_id)

    def change(record: MediaOwner) -> None:
        record.media.remove(_own_media_or_404(record, media_id))
        if isinstance(record, DiveRecord) and record.cover == media_id:
            record.cover = None
        if isinstance(record, PersonRecord) and record.avatar == media_id:
            record.avatar = None

    await _update_owner(store, owner, change, f"Remove attachment from {owner[0]} {owner[1]}")
    await _delete_unused(store, [media])


def _media_or_404(store: Store, media_id: str) -> tuple[tuple[str, str | int], MediaRef]:
    owner = store.media_owner.get(media_id)
    if owner is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    kind, key = owner
    record: MediaOwner | None
    if kind == "dive":
        record = store.dives.get(int(key))
    elif kind == "site":
        record = store.sites.get(str(key))
    elif kind == "person":
        record = store.people.get(str(key))
    else:
        record = store.gear_items.get(str(key))
    if record is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    return owner, _own_media_or_404(record, media_id)


async def _update_owner(
    store: Store, owner: tuple[str, str | int], change: Callable[[MediaOwner], None], message: str
) -> MediaOwner:
    """Apply ``change`` to the record that has a file, as it is stored now; 404 when it is gone."""
    kind, key = owner

    def changed[T: MediaOwner](record: T) -> T:
        change(record)
        return record

    try:
        if kind == "dive":
            return await store.update_dive(int(key), changed, message)
        if kind == "site":
            return await store.update_site(str(key), changed, message)
        if kind == "person":
            return await store.update_person(str(key), changed, message)
        return await store.update_gear(lambda gear: changed(gear.items[str(key)]), message)
    except KeyError:
        raise HTTPException(status_code=404, detail="Attachment not found") from None


def _upload_size(file: UploadFile, what: str = "This file is") -> int:
    """How many bytes an uploaded file has; one over the limit is refused (413)."""
    size = file.size or 0
    if size > get_settings().MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=over_upload_limit(what))
    return size


def _processed_photo(file: IO[bytes], square: bool) -> ProcessedImage | None:
    """An uploaded file as :func:`process_image` returns it, None when it is not a photo."""
    data = mapped(file)
    return process_image(data, square=square) if image_format(data) is not None else None


async def _put_all(storage: Storage, contents: dict[str, tuple[Content, str]]) -> None:
    """Store every content with its type under its key, or none when one of them fails."""
    begun: list[str] = []
    try:
        for key, (content, mime) in contents.items():
            begun.append(key)
            await storage.put(key, content, mime)
    except BaseException as exc:
        for key in begun:
            with contextlib.suppress(Exception):
                await storage.delete(key)
        if is_disk_trouble(exc):
            raise HTTPException(507, detail=DISK_TROUBLE) from exc
        raise


async def _store_upload(
    file: UploadFile,
    kind: str,
    public: bool | None,
    *,
    image_public: bool = True,
    image_only: bool = False,
) -> MediaRef:
    """Store an upload: a photo processed into a clean original and variants, anything else as is.

    A photo is recognised by its bytes; the declared type only decides that bytes Pillow cannot
    read are an error (400). Without ``public`` a photo gets ``image_public`` and any other
    file stays private, since only photos lose their metadata here. ``image_only`` refuses a
    file that is not a photo.
    """
    size = _upload_size(file)
    if not size:
        raise HTTPException(status_code=400, detail="Empty file")
    mime = file.content_type or "application/octet-stream"
    storage = get_storage()
    media_id = uuid4().hex
    base = f"{datetime.now(UTC).strftime('%Y/%m')}/{media_id}"
    variants: list[str] = []
    width = height = None
    taken_at = None
    try:
        processed = await run_photo_job(partial(_processed_photo, file.file, kind == "avatar"))
    except PhotoTooLarge as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except NoRoomForPhoto as exc:
        raise HTTPException(503, detail=str(exc), headers={"Retry-After": "60"}) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Could not read image") from exc
    is_image = processed is not None
    if not is_image and (image_only or mime in IMAGE_MIMES):
        raise HTTPException(status_code=400, detail="Could not read image")

    if processed is not None:
        ext = "png" if processed.original_mime == "image/png" else "jpg"
        key = f"{base}.{ext}"
        variants = list(processed.variants)
        contents: dict[str, tuple[Content, str]] = {
            key: (processed.original, processed.original_mime),
            **{
                variant_key(key, name): (blob, "image/webp")
                for name, blob in processed.variants.items()
            },
        }
        await _put_all(storage, contents)
        width, height = processed.width, processed.height
        taken_at = processed.taken_at
        mime = processed.original_mime
        size = len(processed.original)
    else:
        raw_ext = (
            (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
        )
        key = f"{base}.{re.sub(r'[^a-z0-9]', '', raw_ext)[:8] or 'bin'}"
        await _put_all(storage, {key: (file.file, mime)})

    return MediaRef(
        id=media_id,
        key=key,
        kind=kind,
        mime=mime,
        bytes=size,
        width=width,
        height=height,
        taken_at=taken_at,
        public=public if public is not None else is_image and image_public,
        variants=variants,
        original_name=(file.filename or "")[:255],
    )


async def _delete_unused(store: Store, files: list[MediaRef]) -> None:
    """Delete the files that no saved record has any more; call it once the record is saved."""
    for media in files:
        if not store.media_referrers(media.key):
            await _delete_files(get_storage(), media)


async def _delete_files(storage: Storage, media: MediaRef) -> None:
    if media.key.startswith(("repo:", COMMONS_PREFIX)):
        return
    await storage.delete(media.key)
    for name in media.variants:
        await storage.delete(variant_key(media.key, name))


# ── Sites ───────────────────────────────────────────────────────────────────


def _site_or_404(store: Store, site_id: str) -> SiteRecord:
    site = store.sites.get(site_id)
    if site is None:
        raise HTTPException(status_code=404, detail="Site not found")
    return site


async def _update_site(
    store: Store,
    site_id: str,
    change: Callable[[SiteRecord], SiteRecord],
    message: str,
    *,
    fork: bool = False,
    note: str | None = None,
) -> SiteRecord:
    """:meth:`Store.update_site`, with a site that is gone answered as 404."""
    try:
        return await store.update_site(site_id, change, message, fork=fork, note=note)
    except KeyError:
        raise HTTPException(status_code=404, detail="Site not found") from None


@router.get("/sites", response_model=list[SiteOut])
async def admin_sites(store: StoreDep) -> list[SiteOut]:
    sites = sorted(store.sites.values(), key=lambda s: s.name.lower())
    return [dive_service.site_out(store, s, True) for s in sites]


@router.get("/sites/nearby", response_model=NearbySitesOut)
async def admin_sites_nearby(
    store: StoreDep,
    lat: Annotated[float | None, Query(ge=-90, le=90)] = None,
    lon: Annotated[float | None, Query(ge=-180, le=180)] = None,
    name: Annotated[str | None, Query(max_length=200)] = None,
    radius_m: Annotated[float, Query(gt=0, le=50_000)] = MATCH_RADIUS_M,
    limit: Annotated[int, Query(ge=1, le=50)] = 8,
) -> NearbySitesOut:
    """Sites that may already be the one being created: name or alias matches, or within reach.

    Needs ``lat`` and ``lon`` together, ``name``, or both (422 otherwise).
    """
    if (lat is None) != (lon is None):
        raise HTTPException(status_code=422, detail="lat and lon go together")
    if lat is None and not (name or "").strip():
        raise HTTPException(status_code=422, detail="Give lat and lon, a name, or both")
    return admin_views.nearby_sites(store, lat, lon, name, radius_m, limit)


@router.get("/sites/{site_id}", response_model=SiteOut)
async def admin_get_site(site_id: str, store: StoreDep) -> SiteOut:
    return dive_service.site_out(store, _site_or_404(store, site_id), True)


@router.post("/sites", response_model=SiteOut, status_code=status.HTTP_201_CREATED)
async def admin_create_site(body: SiteIn, store: StoreDep) -> SiteOut:
    """Create a personal site.

    The id must match ``{iso3}-{slug}`` (422 naming the pattern otherwise) and be free (409,
    saying whether the log or the commons has it). The country must be a known ISO 3166
    alpha-3 code (stored in capitals) and the id starts with it in lower case, or with
    ``xxx-`` when there is no country; the region must exist. Those 422s list the fields like
    a validation error. Existing sites keep whatever id they have, so the checks are on create
    only.
    """
    if not SITE_ID.match(body.site_id):
        raise HTTPException(
            status_code=422, detail=f"Site id {body.site_id!r} does not match {SITE_ID.pattern}"
        )
    country = body.country.upper() if body.country else None
    errors: dict[str, str] = {}
    if country is not None and country not in COUNTRIES:
        errors["country"] = f"Unknown country code {country!r}"
    prefix = country.lower() if country else UNKNOWN_COUNTRY
    if not errors and body.site_id.split("-", 1)[0] != prefix:
        errors["site_id"] = f"A site id here starts with {prefix}-"
    if body.region and body.region not in store.regions:
        errors["region"] = f"Unknown region {body.region!r}"
    if errors:
        raise HTTPException(
            status_code=422,
            detail=[
                {"loc": ["body", field], "msg": msg, "type": "value_error"}
                for field, msg in errors.items()
            ],
        )
    record = _site_from(body, None)
    record.country = country
    try:
        saved = await store.create_site(record, f"Add site {record.site_id}")
    except SiteIdTakenError as exc:
        where = "the commons" if exc.origin == "commons" else "your log"
        raise HTTPException(
            status_code=409, detail=f"Site id {exc.site_id} is already in use in {where}"
        ) from None
    return dive_service.site_out(store, saved, True)


@router.put("/sites/{site_id}", response_model=SiteOut)
async def admin_update_site(
    site_id: str, body: SiteIn, store: StoreDep, fork: bool = False
) -> SiteOut:
    """Replace a site.

    On a commons site only overlay material is accepted (422 otherwise); ``fork=true`` writes
    a personal copy that shadows the commons record instead. ``revision`` and ``changelog`` in
    the body are ignored and the stored ones kept, so a stale editor form cannot rewind a
    revision; the server moves to the next revision when an objective field changes, with
    ``note`` as the changelog entry when one is given.
    """
    _site_or_404(store, site_id)
    if body.site_id != site_id:
        raise HTTPException(status_code=422, detail="A site keeps its id")
    message = f"Fork site {site_id}" if fork else f"Update site {site_id}"
    note = (body.note or "").strip() or None
    if note:
        message = f"{message}: {note}"
    saved = await _update_site(
        store, site_id, lambda site: _site_from(body, site), message, fork=fork, note=note
    )
    return dive_service.site_out(store, saved, True)


@router.patch("/sites/{site_id}", response_model=SiteOut)
async def admin_patch_site(site_id: str, body: SitePatch, store: StoreDep) -> SiteOut:
    """Change the default map, prices or location visibility; the latter is objective."""

    def change(site: SiteRecord) -> SiteRecord:
        for key, value in body:
            if value is not None:
                setattr(site, key, value)
        return site

    saved = await _update_site(store, site_id, change, f"Update site {site_id}")
    return dive_service.site_out(store, saved, True)


@router.post("/sites/{site_id}/pin", response_model=SiteOut)
async def admin_pin_site(site_id: str, store: StoreDep) -> SiteOut:
    """Mark an overlay or fork as reviewed against the current commons revision.

    404 for a personal site, a site without a commons record, or a commons site without an
    overlay: there is nothing pinned.
    """
    _site_or_404(store, site_id)
    try:
        saved = await store.pin_site(site_id)
    except NothingToPinError:
        raise HTTPException(status_code=404, detail="Nothing to pin") from None
    return dive_service.site_out(store, saved, True)


@router.delete("/sites/{site_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_site(site_id: str, store: StoreDep) -> None:
    """Delete a personal site, a fork (back to the commons) or the overlay of a commons site."""
    _site_or_404(store, site_id)
    origin = store.site_origin.get(site_id, "log")

    def check() -> None:
        if store.site_origin.get(site_id) == "log" and store.dives_by_site.get(site_id):
            raise HTTPException(status_code=409, detail="Site still has dives")

    what = {"log": "site", "fork": "fork of site", "commons": "overlay of site"}[origin]
    try:
        await store.delete_site(site_id, f"Delete {what} {site_id}", check)
    except KeyError:
        raise HTTPException(status_code=404, detail="Site not found") from None
    except MapInUseError as exc:
        raise HTTPException(status_code=409, detail=f"{exc}s of this site") from exc


def _site_from(body: SiteIn, existing: SiteRecord | None) -> SiteRecord:
    payload = existing.model_dump() if existing else {}
    payload.update(body.model_dump(exclude={"description_md", "note"}))
    if existing:
        payload["media"] = existing.media
        payload["maps"] = existing.maps
        payload["reference_maps"] = existing.reference_maps
    record = SiteRecord.model_validate(payload)
    record.body_md = body.description_md
    return record


# ── Site maps ───────────────────────────────────────────────────────────────


def _author() -> str | None:
    return get_settings().OWNER_NAME or None


def _map_or_404(store: Store, map_id: str) -> SiteMapRecord:
    record = store.maps.get(map_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Map not found")
    return record


@router.post(
    "/sites/{site_id}/maps", response_model=SiteMapOut, status_code=status.HTTP_201_CREATED
)
async def admin_create_map(site_id: str, body: SiteMapIn, store: StoreDep) -> SiteMapOut:
    _site_or_404(store, site_id)
    deleted = await asyncio.to_thread(store.deleted_map_ids, site_id)

    def build() -> SiteMapRecord:
        return SiteMapRecord(
            id=_new_map_id(store, site_id, deleted),
            site_id=_site_or_404(store, site_id).site_id,
            sort=len(store.maps_by_site.get(site_id, [])),
            **body.data.model_dump(by_alias=True),
        )

    note = f": {body.note}" if body.note else ""
    record = await store.add_map(build, lambda drawn: f"Add map {drawn.id}{note}")
    return dive_service.site_map_out(store, record)


def _new_map_id(store: Store, site_id: str, deleted: set[str]) -> str:
    """A free id for a map of a site; ``-p<n>`` where the commons may add maps of its own.

    The id of a deleted map stays unused: an editor that is still open on that map would save its
    drawing over the new one.
    """

    def taken(map_id: str) -> bool:
        return map_id in deleted or store.map_id_taken(map_id)

    existing = store.maps_by_site.get(site_id, [])
    if store.site_origin.get(site_id) in ("commons", "fork"):
        personal = sum(1 for m in existing if PERSONAL_MAP_ID.search(m))
        map_id = f"{site_id}-p{personal + 1}"
        while taken(map_id):
            personal += 1
            map_id = f"{site_id}-p{personal + 1}"
        return map_id
    map_id = f"{site_id}-{len(existing) + 1}"
    while taken(map_id):
        map_id = f"{site_id}-{uuid4().hex[:6]}"
    return map_id


@router.post("/maps/{map_id}/copy", response_model=SiteMapOut, status_code=status.HTTP_201_CREATED)
async def admin_copy_map(map_id: str, store: StoreDep) -> SiteMapOut:
    """Make a personal copy of a commons map and show it first on its site.

    The commons map stays as it is, and so do the routes that dives have on it. 409 when the
    map is already a personal one.
    """

    drawn = _map_or_404(store, map_id)
    deleted = await asyncio.to_thread(store.deleted_map_ids, drawn.site_id)

    def build() -> SiteMapRecord:
        source = _map_or_404(store, map_id)
        if store.map_origin.get(map_id) != "commons":
            raise HTTPException(status_code=409, detail="This map is already your own")
        _site_or_404(store, source.site_id)
        return SiteMapRecord(
            id=_new_map_id(store, source.site_id, deleted),
            site_id=source.site_id,
            sort=len(store.maps_by_site.get(source.site_id, [])),
            copied_from=f"{source.id}@{source.revision}",
            **source.model_dump(by_alias=True, include=set(SiteMap.model_fields)),
        )

    record = await store.add_map(build, lambda drawn: f"Copy commons map {map_id} to {drawn.id}")

    def show(site: SiteRecord) -> SiteRecord:
        site.default_map = f"drawn:{record.id}"
        return site

    message = f"Show map {record.id} first on {record.site_id}"
    await _update_site(store, record.site_id, show, message)
    return dive_service.site_map_out(store, record)


@router.post("/sites/{site_id}/maps/seed", response_model=SiteMapSeedOut)
async def admin_seed_map(
    site_id: str,
    body: SiteMapSeedIn,
    store: StoreDep,
    overpass: Annotated[OverpassClient, Depends(get_overpass_client)],
) -> SiteMapSeedOut:
    """A starter site map from OpenStreetMap around the site; nothing is saved.

    The radius defaults to one per site type. 404 when the site is unknown or has no
    coordinates, 503 when Overpass does not answer within its timeout.
    """
    site = _site_or_404(store, site_id)
    if site.lat is None or site.lon is None:
        raise HTTPException(status_code=404, detail="Site has no coordinates")
    radius = body.radius_m or RADIUS.get(site.type, 700)
    try:
        osm = await overpass.fetch(site.lat, site.lon, radius)
    except OverpassError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    origin = {"lat": site.lat, "lon": site.lon, "name": site.name, "short_name": site.short_name}
    raw = await asyncio.to_thread(starter_map, origin, osm, radius)
    return SiteMapSeedOut(
        source=body.source,
        radius_m=radius,
        elements=len(osm.get("elements", [])),
        map=SiteMapDraft.model_validate(raw),
    )


@router.put("/maps/{map_id}", response_model=SiteMapOut)
async def admin_update_map(map_id: str, body: SiteMapIn, store: StoreDep) -> SiteMapOut:
    """Overwrite the drawing; an unchanged one is not saved again.

    A station that is taken off the map leaves its id in ``retired_nodes``. Another station that
    comes with such an id gets a new one; the answer has it.
    """
    stored = _map_or_404(store, map_id)
    earlier = await asyncio.to_thread(overlays.earlier_stations, store, stored, body.data)

    def change(record: SiteMapRecord) -> SiteMapRecord | None:
        settled = overlays.settle_ids(record, body.data, body.renamed_nodes, earlier)
        incoming, renamed = settled.data.model_dump(by_alias=True), settled.renamed
        same = record.model_dump(by_alias=True, include=set(incoming)) == incoming
        if same and renamed == record.renamed_nodes:
            return None
        revision, changelog = prepend_change(
            record.revision, record.changelog, body.note or "Updated the drawing", _author()
        )
        return SiteMapRecord.model_validate(
            {
                **record.model_dump(by_alias=True),
                **incoming,
                "revision": revision,
                "changelog": changelog,
                "renamed_nodes": renamed,
                "retired_nodes": settled.retired,
            }
        )

    message = f"Update map {map_id}" + (f": {body.note}" if body.note else "")
    try:
        saved = await store.update_map(map_id, change, message)
    except KeyError:
        raise HTTPException(status_code=404, detail="Map not found") from None
    return dive_service.site_map_out(store, saved)


@router.post("/maps/{map_id}/changes", response_model=MapChangeOut)
async def admin_preview_map(map_id: str, body: SiteMapIn, store: StoreDep) -> MapChangeOut:
    """What saving this drawing does to the dives on the map; nothing is saved.

    Each dive comes with its overlay on the map as it is now and on the drawing sent.
    """
    record = _map_or_404(store, map_id)
    return await asyncio.to_thread(
        overlays.change_of_map, store, record, body.data, body.renamed_nodes
    )


@router.get("/maps/{map_id}/dives", response_model=list[MapDiveOut])
async def admin_map_dives(map_id: str, store: StoreDep) -> list[MapDiveOut]:
    """The dives with an overlay on the map, and which of those need a look."""
    _map_or_404(store, map_id)
    return [overlays.map_dive_out(store, dive) for dive in overlays.map_dives(store, map_id)]


@router.get("/maps/{map_id}/versions", response_model=list[MapVersionOut])
async def admin_map_versions(map_id: str, store: StoreDep) -> list[MapVersionOut]:
    """The revisions of the map in the log's git history, newest first; none without git."""
    record = _map_or_404(store, map_id)
    versions = await asyncio.to_thread(store.map_versions, record)
    return [
        MapVersionOut(
            revision=v.revision,
            date=v.date,
            author=v.author,
            note=v.note,
            current=v.revision == record.revision,
        )
        for v in versions
    ]


async def _version_or_404(store: Store, record: SiteMapRecord, revision: int) -> SiteMapRecord:
    found = await asyncio.to_thread(store.map_at, record, revision)
    if found is None:
        raise HTTPException(status_code=404, detail=f"There is no version {revision} of this map")
    return found


@router.get("/maps/{map_id}/versions/{revision}", response_model=SiteMapOut)
async def admin_map_version(map_id: str, revision: int, store: StoreDep) -> SiteMapOut:
    """The map as it was at an earlier revision."""
    record = _map_or_404(store, map_id)
    return dive_service.site_map_out(store, await _version_or_404(store, record, revision))


@router.post("/maps/{map_id}/versions/{revision}/restore", response_model=SiteMapOut)
async def admin_restore_map(map_id: str, revision: int, store: StoreDep) -> SiteMapOut:
    """Bring an earlier drawing back, as a new revision; the dives follow as with any change."""
    old = await _version_or_404(store, _map_or_404(store, map_id), revision)

    def change(record: SiteMapRecord) -> SiteMapRecord | None:
        return overlays.brought_back(record, old, _author())

    try:
        saved = await store.update_map(
            map_id, change, f"Bring back version {revision} of map {map_id}"
        )
    except KeyError:
        raise HTTPException(status_code=404, detail="Map not found") from None
    return dive_service.site_map_out(store, saved)


@router.delete(
    "/maps/{map_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
    responses={409: {"model": MapInUseOut}},
)
async def admin_delete_map(map_id: str, store: StoreDep) -> JSONResponse | None:
    """Delete a map; 409 with the dives when some have an overlay on it."""
    _map_or_404(store, map_id)
    try:
        await store.delete_map(map_id, f"Delete map {map_id}")
    except KeyError:
        raise HTTPException(status_code=404, detail="Map not found") from None
    except MapInUseError as exc:
        dives = [overlays.map_dive_out(store, store.dives[number]) for number in exc.dives]
        used = MapInUseOut(detail=str(exc), dives=dives)
        return JSONResponse(status_code=409, content=used.model_dump(mode="json"))
    return None


@router.put("/sites/{site_id}/maps/order", response_model=list[SiteMapOut])
async def admin_order_maps(site_id: str, body: list[str], store: StoreDep) -> list[SiteMapOut]:
    _site_or_404(store, site_id)
    await store.order_maps(site_id, body, f"Reorder maps of {site_id}")
    ordered = [store.maps[m] for m in store.maps_by_site.get(site_id, [])]
    return [dive_service.site_map_out(store, m) for m in ordered]


# ── Trips ───────────────────────────────────────────────────────────────────


def _trip_out(override: TripRecord | None, derived: Trip | None) -> TripOut:
    """A trip for the editor: the override file's fields when there is one, else the derived trip.

    The name falls back to the derived one when the override leaves it empty; ``days`` always
    comes from the derived trip, since an override without dates spans nothing on its own.
    """
    if override is not None:
        return TripOut(
            slug=override.slug,
            name=override.name or (derived.name if derived else override.slug),
            start_date=override.start_date,
            end_date=override.end_date,
            description_md=override.body_md,
            days=derived.days if derived else None,
            custom=True,
        )
    if derived is None:
        raise HTTPException(status_code=404, detail="Trip not found")
    return TripOut(
        slug=derived.slug,
        name=derived.name,
        start_date=derived.start,
        end_date=derived.end,
        description_md=derived.description_md,
        days=derived.days,
    )


def _trip_start(store: Store, slug: str) -> date:
    derived = store.trip_index(True).trips.get(slug)
    if derived is not None:
        return derived.start
    override = store.trips.get(slug)
    return (override.start_date if override else None) or date.min


@router.get("/trips", response_model=list[TripOut])
async def admin_trips(store: StoreDep) -> list[TripOut]:
    """Trips the owner sees on the site plus overrides that claim no dives, newest first."""
    derived = store.trip_index(True).trips
    slugs = sorted(
        set(derived) | set(store.trips), key=lambda s: (_trip_start(store, s), s), reverse=True
    )
    return [_trip_out(store.trips.get(s), derived.get(s)) for s in slugs]


@router.get("/trips/{slug}", response_model=TripOut)
async def admin_get_trip(slug: str, store: StoreDep) -> TripOut:
    return _trip_out(store.trips.get(slug), store.trip_index(True).trips.get(slug))


@router.post("/trips", response_model=TripOut, status_code=status.HTTP_201_CREATED)
async def admin_create_trip(body: TripIn, store: StoreDep) -> TripOut:
    trip = TripRecord(**body.model_dump(exclude={"description_md"}), body_md=body.description_md)
    try:
        await store.add_trip(trip, f"Add trip {trip.slug}")
    except KeyError:
        raise HTTPException(status_code=409, detail="Trip slug already in use") from None
    return _trip_out(trip, store.trip_index(True).trips.get(trip.slug))


@router.put("/trips/{slug}", response_model=TripOut)
async def admin_update_trip(slug: str, body: TripIn, store: StoreDep) -> TripOut:
    """Change an override's name, dates and description; ``merge`` and ``cover`` are kept."""
    fields = body.model_dump(exclude={"description_md"}) | {"slug": slug}

    def change(existing: TripRecord) -> TripRecord:
        trip = TripRecord.model_validate(existing.model_dump() | fields)
        trip.body_md = body.description_md
        return trip

    try:
        trip = await store.update_trip(slug, change, f"Update trip {slug}")
    except KeyError:
        raise HTTPException(status_code=404, detail="Trip not found") from None
    return _trip_out(trip, store.trip_index(True).trips.get(slug))


@router.delete("/trips/{slug}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_trip(slug: str, store: StoreDep) -> None:
    """Remove the override file; a derived trip it renamed or merged shows again."""
    try:
        await store.delete_trip(slug, f"Delete trip {slug}")
    except KeyError:
        raise HTTPException(status_code=404, detail="Trip override not found") from None


# ── Regions ─────────────────────────────────────────────────────────────────


def _region_record(body: RegionIn, existing: RegionRecord | None) -> RegionRecord:
    payload = existing.model_dump() if existing else {}
    payload.update(
        region=body.id,
        name=body.name,
        country=body.country.upper() if body.country else None,
        waters=[w.strip() for w in body.waters if w.strip()],
    )
    record = RegionRecord.model_validate(payload)
    record.body_md = body.body_md
    return record


def _region_or_404(store: Store, region_id: str) -> RegionRecord:
    region = store.regions.get(region_id)
    if region is None:
        raise HTTPException(status_code=404, detail="Region not found")
    return region


def _admin_region_out(store: Store, region_id: str) -> RegionOut:
    out = region_out(store, region_id, True, with_body=False)
    out.body_md = store.regions[region_id].body_md
    return out


@router.get("/regions", response_model=list[RegionOut])
async def admin_regions(store: StoreDep) -> list[RegionOut]:
    """Every region with its sites and dive count, and its description for the editor."""
    return [_admin_region_out(store, rid) for rid in sorted(store.regions)]


@router.post("/regions", response_model=RegionOut, status_code=status.HTTP_201_CREATED)
async def admin_create_region(body: RegionIn, store: StoreDep) -> RegionOut:
    record = _region_record(body, None)
    try:
        await store.add_region(record, f"Add region {record.region}")
    except KeyError:
        raise HTTPException(status_code=409, detail="Region id already in use") from None
    return _admin_region_out(store, record.region)


@router.put("/regions/{region_id}", response_model=RegionOut)
async def admin_update_region(region_id: str, body: RegionIn, store: StoreDep) -> RegionOut:
    _region_or_404(store, region_id)
    if body.id != region_id:
        raise HTTPException(status_code=422, detail="A region keeps its id")
    message = f"Update region {region_id}"
    try:
        await store.update_region(region_id, lambda region: _region_record(body, region), message)
    except KeyError:
        raise HTTPException(status_code=404, detail="Region not found") from None
    return _admin_region_out(store, region_id)


@router.delete("/regions/{region_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_region(region_id: str, store: StoreDep) -> None:

    def check() -> None:
        sites = sum(1 for s in store.sites.values() if s.region == region_id)
        if sites:
            raise HTTPException(status_code=409, detail=f"Still used by {_count(sites, 'site')}")

    try:
        await store.delete_region(region_id, f"Delete region {region_id}", check)
    except KeyError:
        raise HTTPException(status_code=404, detail="Region not found") from None


def _count(n: int, noun: str) -> str:
    return f"{n} {noun}" if n == 1 else f"{n} {noun}s"


# ── People ──────────────────────────────────────────────────────────────────


def _person_or_404(store: Store, person_id: str) -> PersonRecord:
    person = store.people.get(person_id)
    if person is None:
        raise HTTPException(status_code=404, detail="Person not found")
    return person


def person_file_id(first_name: str, last_name: str | None) -> str:
    """``first_last`` (hyphens kept inside a double-barrelled surname) or ``first``."""
    first = slugify(first_name, "_")
    if not last_name:
        return first
    last = slugify(last_name.replace(" - ", "-").replace("-", "\x00"), "_").replace("\x00", "-")
    return f"{first}_{last}"


def unique_slug(store: Store, first_name: str, alias: str | None, keep: str | None = None) -> str:
    """A slug that no other person has as slug or id; ``keep`` is the person it is for.

    A slug that ``keep`` has already may be another's id, so that a page keeps its address.
    """
    base = slugify(alias or first_name)
    others = [p for p in store.people.values() if p.id != keep]
    taken = {p.slug for p in others}
    ids = {p.id for p in others}
    own = store.people[keep].slug if keep in store.people else None
    slug, n = base, 1
    while slug in taken or (slug in ids and slug != own):
        n += 1
        slug = f"{base}-{n}"
    return slug


@router.get("/people", response_model=list[PersonPrivate])
async def admin_people(store: StoreDep) -> list[PersonPrivate]:
    people = sorted(store.people.values(), key=lambda p: p.full_name.lower())
    return [dive_service.person_private(store, p) for p in people]


@router.get("/people/{person_id}", response_model=PersonPrivate)
async def admin_get_person(person_id: str, store: StoreDep) -> PersonPrivate:
    return dive_service.person_private(store, _person_or_404(store, person_id))


@router.delete("/people/{person_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_person(person_id: str, store: StoreDep) -> None:
    """Remove the person file and their media; refused while any dive still names them."""

    def check() -> None:
        dives = dive_service.person_dive_count(store, person_id)
        if dives:
            raise HTTPException(status_code=409, detail=f"Still named on {_count(dives, 'dive')}")

    try:
        person = await store.delete_person(person_id, f"Delete person {person_id}", check)
    except KeyError:
        raise HTTPException(status_code=404, detail="Person not found") from None
    await _delete_unused(store, person.media)


@router.post("/people", response_model=PersonPrivate, status_code=status.HTTP_201_CREATED)
async def admin_create_person(body: PersonIn, store: StoreDep) -> PersonPrivate:
    person_id = person_file_id(body.first_name, body.last_name)

    def build() -> PersonRecord:
        return PersonRecord(
            id=person_id,
            slug=unique_slug(store, body.first_name, body.alias),
            **body.model_dump(exclude={"bio_md"}),
            body_md=body.bio_md or "",
        )

    try:
        person = await store.add_person(build, f"Add person {person_id}")
    except KeyError:
        raise HTTPException(status_code=409, detail=f"Person {person_id} already exists") from None
    return dive_service.person_private(store, person)


@router.put("/people/{person_id}", response_model=PersonPrivate)
async def admin_update_person(person_id: str, body: PersonIn, store: StoreDep) -> PersonPrivate:
    """Replace a person's fields; without ``bio_md`` the bio stays as it is."""

    def change(existing: PersonRecord) -> PersonRecord:
        payload = existing.model_dump()
        payload.update(body.model_dump(exclude={"bio_md"}))
        payload["slug"] = unique_slug(store, body.first_name, body.alias, keep=person_id)
        person = PersonRecord.model_validate(payload)
        person.body_md = existing.body_md if body.bio_md is None else body.bio_md
        return person

    try:
        person = await store.update_person(person_id, change, f"Update person {person_id}")
    except KeyError:
        raise HTTPException(status_code=404, detail="Person not found") from None
    return dive_service.person_private(store, person)


# ── Gear ────────────────────────────────────────────────────────────────────


def _gear_item_out(item: GearItemRecord) -> GearItemOut:
    photo = next((m for m in item.media if m.kind == "photo"), None)
    return GearItemOut(
        id=item.id,
        name=item.name,
        category=item.category,
        brand=item.brand,
        model=item.model,
        acquired=item.acquired,
        retired=item.retired,
        notes_md=item.notes_md,
        sort=item.sort,
        photo_url=dive_service.best_variant(photo, "w800", "thumb") if photo else None,
    )


def _gear_setup_out(store: Store, setup: GearSetupRecord) -> GearSetupOut:
    return GearSetupOut(
        id=setup.id,
        slug=setup.id,
        name=setup.name,
        description_md=setup.description_md,
        sort=setup.sort,
        items=[_gear_item_out(store.gear_items[i]) for i in setup.items if i in store.gear_items],
        tanks=[dive_service.tank_out(t) for t in setup.tanks],
        suit=setup.suit,
        weights_kg=setup.weights_kg,
    )


@router.get("/gear/items", response_model=list[GearItemOut])
async def admin_gear_items(store: StoreDep) -> list[GearItemOut]:
    items = sorted(store.gear_items.values(), key=lambda i: (i.sort, i.name))
    return [_gear_item_out(i) for i in items]


@router.post("/gear/items", response_model=GearItemOut, status_code=status.HTTP_201_CREATED)
async def admin_create_gear_item(body: GearItemIn, store: StoreDep) -> GearItemOut:
    name = slugify(body.name)

    def add(gear: Gear) -> GearItemRecord:
        item_id = name
        while item_id in gear.items:
            item_id = f"{name}-{uuid4().hex[:4]}"
        gear.items[item_id] = GearItemRecord(id=item_id, **body.model_dump())
        return gear.items[item_id]

    return _gear_item_out(await store.update_gear(add, f"Add gear item {name}"))


@router.put("/gear/items/{item_id}", response_model=GearItemOut)
async def admin_update_gear_item(item_id: str, body: GearItemIn, store: StoreDep) -> GearItemOut:
    def change(gear: Gear) -> GearItemRecord:
        if item_id not in gear.items:
            raise HTTPException(status_code=404, detail="Gear item not found")
        media = gear.items[item_id].media
        gear.items[item_id] = GearItemRecord(id=item_id, media=media, **body.model_dump())
        return gear.items[item_id]

    return _gear_item_out(await store.update_gear(change, f"Update gear item {item_id}"))


@router.delete("/gear/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_gear_item(item_id: str, store: StoreDep) -> None:
    def change(gear: Gear) -> None:
        if gear.items.pop(item_id, None) is None:
            raise HTTPException(status_code=404, detail="Gear item not found")
        for setup in gear.setups.values():
            setup.items = [i for i in setup.items if i != item_id]

    await store.update_gear(change, f"Delete gear item {item_id}")


@router.get("/gear/setups", response_model=list[GearSetupOut])
async def admin_gear_setups(store: StoreDep) -> list[GearSetupOut]:
    setups = sorted(store.gear_setups.values(), key=lambda s: (s.sort, s.name))
    return [_gear_setup_out(store, s) for s in setups]


@router.post("/gear/setups", response_model=GearSetupOut, status_code=status.HTTP_201_CREATED)
async def admin_create_gear_setup(body: GearSetupIn, store: StoreDep) -> GearSetupOut:
    def add(gear: Gear) -> GearSetupRecord:
        if body.slug in gear.setups:
            raise HTTPException(status_code=409, detail="Setup slug already in use")
        return _put_setup(gear, body.slug, body)

    setup = await store.update_gear(add, f"Add gear setup {body.slug}")
    return _gear_setup_out(store, setup)


def _put_setup(gear: Gear, setup_id: str, body: GearSetupIn) -> GearSetupRecord:
    """Put the setup of a form in ``gear``, with the items that exist."""
    setup = GearSetupRecord(
        id=setup_id,
        name=body.name,
        description_md=body.description_md,
        sort=body.sort,
        items=[i for i in body.item_ids if i in gear.items],
        tanks=[TankRecord.model_validate(t.model_dump()) for t in body.tanks],
        suit=body.suit or None,
        weights_kg=body.weights_kg,
    )
    gear.setups[setup_id] = setup
    return setup


@router.put("/gear/setups/{setup_id}", response_model=GearSetupOut)
async def admin_update_gear_setup(
    setup_id: str, body: GearSetupIn, store: StoreDep
) -> GearSetupOut:
    def change(gear: Gear) -> GearSetupRecord:
        if setup_id not in gear.setups:
            raise HTTPException(status_code=404, detail="Gear setup not found")
        return _put_setup(gear, setup_id, body)

    setup = await store.update_gear(change, f"Update gear setup {setup_id}")
    return _gear_setup_out(store, setup)


@router.delete("/gear/setups/{setup_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_gear_setup(setup_id: str, store: StoreDep) -> None:
    def change(gear: Gear) -> None:
        if gear.setups.pop(setup_id, None) is None:
            raise HTTPException(status_code=404, detail="Gear setup not found")

    await store.update_gear(change, f"Delete gear setup {setup_id}")


# ── Editor helpers ──────────────────────────────────────────────────────────


@router.post("/preview/markdown", response_model=MarkdownPreviewOut)
async def admin_preview_markdown(body: MarkdownPreviewIn) -> MarkdownPreviewOut:
    """Markdown rendered and sanitised exactly as the public pages show it."""
    return MarkdownPreviewOut(html=render(body.md) or "")


@router.get("/meta/site-fields", response_model=SiteFieldsOut)
async def admin_site_fields() -> SiteFieldsOut:
    """Which site fields are objective (fork to edit), personal, additive or a preference."""
    return SiteFieldsOut(
        objective=list(OBJECTIVE_FIELDS),
        personal=list(PERSONAL_FIELDS),
        additive=list(ADDITIVE_FIELDS),
        preference=list(PREFERENCE_FIELDS),
    )


# ── Files that are never public ─────────────────────────────────────────────


@router.get("/files/reference/{path:path}", include_in_schema=False)
async def admin_reference_file(path: str, store: StoreDep) -> Response:
    """Third-party maps kept for reference; served to the owner only, never cached."""
    file = store.reference_file(path)
    if file is None:
        raise HTTPException(status_code=404)
    headers = file_headers(path, "private, no-store")
    return FileResponse(file, media_type=headers.pop("Content-Type"), headers=headers)


# ── Repository ──────────────────────────────────────────────────────────────


@router.get("/repo/status", response_model=RepoStatus)
async def admin_repo_status(store: StoreDep) -> RepoStatus:
    """State of the log repository, the commons checkout and the last load."""
    status_ = await store.git.status()
    commons_state = None
    if store.commons is not None:
        commons_state = str((await store.commons.git.status())["state"])
    return RepoStatus(
        **status_,
        load_errors=store.errors,
        notices=store.status,
        commons_head=store.commons_head(),
        commons_state=commons_state,
    )


@router.post("/repo/push", response_model=RepoStatus)
async def admin_repo_push(store: StoreDep) -> RepoStatus:
    await store.git.push()
    return await admin_repo_status(store)


@router.post("/repo/pull", response_model=RepoStatus)
async def admin_repo_pull(store: StoreDep) -> RepoStatus:
    """Pull the log and the commons, and read everything again, also files edited by hand.

    What came in for the log is read before anyone can write again. When only the commons
    cannot be pulled the log is up to date all the same, and the answer is a 409.
    """
    ok, out = await store.git.pull()
    if not ok:
        raise HTTPException(status_code=409, detail=out)
    commons = store.commons.git if store.commons and store.commons.git.enabled else None
    if commons is not None:
        ok, out = await commons.fetch()
    async with store.lock:
        if commons is not None and ok:
            ok, out = await commons.fast_forward()
        await store.read_again()
    if not ok:
        raise HTTPException(status_code=409, detail=f"commons: {out}")
    return await admin_repo_status(store)


@router.post("/repo/reload", response_model=RepoStatus)
async def admin_repo_reload(store: StoreDep) -> RepoStatus:
    await store.reload()
    return await admin_repo_status(store)


# ── Import ──────────────────────────────────────────────────────────────────


@router.post("/import/subsurface", response_model=ImportResult)
async def admin_import_subsurface(
    store: StoreDep, file: UploadFile = File(...), dry_run: bool = False, choices: str = ""
) -> ImportResult:
    """Create draft dives (or attach profiles to matching ones) from a Subsurface export.

    A dive is the logged one when number and moment agree. When only one of them does, the
    result lists both dives in ``matches`` and ``choices`` (``0:new,4:attach,5:skip``, by index)
    decides. By default a dive that shares only the number becomes a new draft and one that
    shares only the start is left out, so nothing is attached unasked.

    A new site is public with its position, like any other; the file's notes about it are kept
    as owner-only notes.

    With ``dry_run=true`` nothing is stored or written: the result says which dives would be
    created (with the numbers they would get) or updated, and which sites would be created.
    """
    _upload_size(file)
    data = await file.read()
    try:
        log = parse_subsurface(data)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse export: {exc}") from exc
    try:
        chosen = parse_choices(choices)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    storage = get_storage()
    import_id = "" if dry_run else uuid4().hex
    key = f"imports/{datetime.now(UTC).strftime('%Y/%m')}/{import_id}.xml"
    if not dry_run:
        await storage.put(key, data, "application/xml")

    logged, moves = list(store.dives.values()), store.moves
    by_number = dict(store.dives)
    number = store.next_dive_number()

    sites_by_uuid: dict[str, SiteRecord] = {}
    planned_sites: set[str] = set()
    site_report: list[ImportSiteOut] = []
    for uuid, draft_site in log.sites.items():
        site_match = match_site(draft_site, store.sites)
        if site_match is not None:
            resolved = store.sites[site_match.site_id]
            if (
                not dry_run
                and uuid
                and site_match.matched_by != "uuid"
                and not resolved.subsurface_uuid
            ):
                resolved = await _update_site(
                    store,
                    resolved.site_id,
                    _with_subsurface_uuid(uuid),
                    f"Link Subsurface site to {resolved.site_id}",
                )
        else:
            base_id = site_id_for(None, draft_site.name)
            site_id = base_id
            while site_id in store.sites or site_id in planned_sites:
                site_id = f"{base_id}-{uuid4().hex[:6]}"
            planned_sites.add(site_id)
            resolved = SiteRecord(
                site_id=site_id,
                name=draft_site.name,
                lat=draft_site.lat,
                lon=draft_site.lon,
                subsurface_uuid=uuid or None,
                notes=draft_site.description or None,
            )
            if not dry_run:
                resolved = await _import_site(store, resolved)
        sites_by_uuid[uuid] = resolved
        site_report.append(
            ImportSiteOut(
                subsurface_uuid=uuid or None,
                name=draft_site.name,
                site_id=resolved.site_id,
                outcome="created" if site_match is None else "matched",
                matched_by=site_match.matched_by if site_match else None,
                distance_m=site_match.distance_m if site_match else None,
                origin=store.site_origin.get(resolved.site_id, "log"),
            )
        )

    created: list[int] = []
    updated: list[int] = []
    taken: set[int] = set()
    skipped = 0
    matches: list[ImportMatchOut] = []
    attached: set[int] = set()
    for index, draft in enumerate(log.dives):
        found = match_dive(draft, by_number, logged)
        if found is not None:
            match = found.dive
            can_attach = bool(draft.samples and not match.profiles and match.number not in attached)
            choice: Choice
            if found.agrees == "both" or (found.agrees == "start" and not can_attach):
                choice = "attach" if can_attach else "skip"
            else:
                choice = chosen.get(index, "new" if found.agrees == "number" else "skip")
                if choice == "attach" and not can_attach:
                    choice = "skip"
                in_file = sites_by_uuid.get(draft.site_uuid or "")
                there = store.sites.get(match.site or "")
                matches.append(
                    ImportMatchOut(
                        index=index,
                        agrees=found.agrees,
                        in_file=ImportMatchDive(
                            number=draft.number,
                            date=draft.date,
                            time_in=draft.time_in.strftime("%H:%M") if draft.time_in else None,
                            duration_min=draft.duration_min,
                            max_depth_m=draft.max_depth_m,
                            site=in_file.name if in_file else None,
                        ),
                        logged=ImportMatchDive(
                            number=match.number,
                            date=match.date,
                            time_in=match.time_in,
                            duration_min=match.duration_min,
                            max_depth_m=match.max_depth_m,
                            site=there.name if there else None,
                        ),
                        can_attach=can_attach,
                        choice=choice,
                    )
                )
            if choice == "attach":
                if not dry_run:
                    try:
                        await store.update_dive(
                            match.number,
                            _attach_samples(store, draft, import_id),
                            f"Attach imported profile to dive #{match.number}",
                            seen=Seen(match, moves),
                        )
                    except (KeyError, ChangedError):
                        skipped += 1
                        continue
                attached.add(match.number)
                updated.append(match.number)
            if choice == "skip":
                skipped += 1
            if choice != "new":
                continue

        free = draft.number and not store.number_taken(draft.number) and draft.number not in taken
        dive_number = draft.number if free and draft.number else number
        number = max(number, dive_number + 1)
        taken.add(dive_number)
        if dry_run:
            created.append(dive_number)
            continue

        people: list[str] = []
        for name in filter(None, (" ".join(raw.split()) for raw in draft.buddies)):
            person = store.person_by_name(name)
            if person is None:
                first, _, last = name.partition(" ")
                person_id = person_file_id(first, last or None) or f"person_{uuid4().hex[:8]}"
                person = store.people.get(person_id)
            if person is None:
                person = await _import_person(store, person_id, first, last or None)
            people.append(person.id)

        site = sites_by_uuid.get(draft.site_uuid or "")
        build = _draft_builder(store, draft, site, people, import_id)
        drafted = await store.add_dive(build, lambda dive: f"Import dive #{dive.number} as draft")
        created.append(drafted.number)

    dates = [d.date for d in log.dives]
    report = ImportResult(
        import_id=import_id,
        created=created,
        updated=updated,
        skipped=skipped,
        sites_created=sum(1 for r in site_report if r.outcome == "created"),
        sites_matched=sum(1 for r in site_report if r.outcome == "matched"),
        sites=site_report,
        dry_run=dry_run,
        dives_in_file=len(log.dives),
        first_date=min(dates, default=None),
        last_date=max(dates, default=None),
        matches=matches,
    )
    if dry_run:
        return report
    record = ImportRecord(
        id=import_id,
        format="subsurface-xml",
        original_name=(file.filename or "")[:255],
        storage_key=key,
        created_at=datetime.now(UTC),
        created=created,
        updated=updated,
    )
    await store.save_import(record, f"Record import {import_id[:8]}")
    logger.info(
        "subsurface import: %d created, %d updated, %d skipped", len(created), len(updated), skipped
    )
    return report


def _with_subsurface_uuid(uuid: str) -> Callable[[SiteRecord], SiteRecord]:
    return lambda site: site.model_copy(update={"subsurface_uuid": uuid})


async def _import_site(store: Store, record: SiteRecord) -> SiteRecord:
    """A new site for an import, under another id when somebody took the one planned."""
    planned = record.site_id
    while True:
        try:
            return await store.create_site(record, f"Import site {record.site_id}")
        except (SiteIdTakenError, FileTakenError):
            record.site_id = f"{planned}-{uuid4().hex[:6]}"


async def _import_person(
    store: Store, person_id: str, first_name: str, last_name: str | None
) -> PersonRecord:
    """A new person for a name in an import, or the one who got the id meanwhile."""

    def build() -> PersonRecord:
        return PersonRecord(
            id=person_id,
            slug=unique_slug(store, first_name, None),
            first_name=first_name,
            last_name=last_name,
        )

    try:
        return await store.add_person(build, f"Import person {person_id}")
    except KeyError:
        return store.people[person_id]
    except FileTakenError:
        return await _import_person(store, f"{person_id}_{uuid4().hex[:6]}", first_name, last_name)


def _save_samples(store: Store, draft: DraftDive, number: int) -> str:
    """Write the samples of a Subsurface dive to a profile file of its own."""
    name = computer_import.free_profile_name(store, f"import_{number:05d}")
    return store.save_profile(name, {"source": draft.computer, "samples": draft.samples})


def _draft_builder(
    store: Store,
    draft: DraftDive,
    site: SiteRecord | None,
    people: list[str],
    import_id: str,
) -> Callable[[], DiveRecord]:
    """The draft of a Subsurface dive, numbered as it is written: the file's number if free."""

    def build() -> DiveRecord:
        number = draft.number
        if not number or store.number_taken(number):
            number = store.next_dive_number()
        return DiveRecord(
            number=number,
            date=draft.date,
            time_in=draft.time_in.strftime("%H:%M") if draft.time_in else None,
            duration_min=max(draft.duration_min, 1),
            max_depth_m=draft.max_depth_m,
            avg_depth_m=draft.avg_depth_m,
            water_temp_c=draft.water_temp_c,
            air_temp_c=draft.air_temp_c,
            site=site.site_id if site else None,
            country=site.country if site else None,
            people=people,
            tags=draft.tags,
            gas=gas_for(draft.o2_pct, draft.he_pct),
            o2_pct=draft.o2_pct,
            he_pct=draft.he_pct,
            suit=draft.suit,
            weights_kg=draft.weights_kg,
            rating=draft.rating,
            profiles=[_save_samples(store, draft, number)] if draft.samples else [],
            visibility="draft",
            import_id=import_id,
            body_md=draft.notes,
        )

    return build


def _attach_samples(
    store: Store, draft: DraftDive, import_id: str
) -> Callable[[DiveRecord], DiveRecord]:
    """The change that gives a logged dive the samples of a Subsurface dive."""

    def change(dive: DiveRecord) -> DiveRecord:
        dive.profiles.append(_save_samples(store, draft, dive.number))
        dive.import_id = import_id
        return dive

    return change


async def _read_perdix(file: UploadFile) -> tuple[bytes, ShearwaterDive]:
    """One uploaded export and its dive, read from the start of the file."""
    _upload_size(file, f"{file.filename} is")
    await file.seek(0)
    data = await file.read()
    try:
        return data, parse_shearwater(data)
    except Exception as exc:
        raise HTTPException(
            status_code=400, detail=f"{file.filename}: could not parse export: {exc}"
        ) from exc


@router.post("/import/shearwater", response_model=ImportResult)
async def admin_import_shearwater(
    store: StoreDep, files: list[UploadFile] = File(...), dry_run: bool = False
) -> ImportResult:
    """Attach Perdix profiles to the dives they belong to, or create drafts for new ones.

    A dive matches when it already lists the computer's dive number, or starts within ten
    minutes of the computer's start time. Every file is kept as-is in storage. With
    ``dry_run=true`` nothing is stored or written; the result says what would happen.
    """
    import_id = "" if dry_run else uuid4().hex
    created: list[int] = []
    updated: list[int] = []
    dates: list[date] = []
    skipped = 0
    planned = store.next_dive_number()
    first_key: str | None = None
    profiles = computer_import.Profiles(store)
    for file in files:
        await _read_perdix(file)
    for file in files:
        data, computer = await _read_perdix(file)
        dates.append(computer.start.date())
        match = computer_import.classify(store, computer, serial=None, profiles=profiles)
        key = f"imports/{computer_import.import_month()}/{import_id}-{computer.number}.xml"
        if not dry_run:
            first_key = first_key or key
        try:
            number = await computer_import.apply(
                store,
                computer,
                [(key, data)],
                match,
                import_id=import_id,
                profile_name=_perdix_profile_name(store, computer),
                dry_run=dry_run,
                planned=planned,
            )
        except KeyError:
            skipped += 1
            continue
        if match.status == "have":
            skipped += 1
        elif match.status == "attach":
            updated.append(number)
        else:
            created.append(number)
            planned += 1

    report = ImportResult(
        import_id=import_id,
        created=created,
        updated=updated,
        skipped=skipped,
        sites_created=0,
        dry_run=dry_run,
        dives_in_file=len(dates),
        first_date=min(dates, default=None),
        last_date=max(dates, default=None),
    )
    if dry_run:
        return report
    record = ImportRecord(
        id=import_id,
        format="shearwater-xml",
        original_name=", ".join((f.filename or "")[:60] for f in files)[:255],
        storage_key=first_key or "",
        created_at=datetime.now(UTC),
        created=created,
        updated=updated,
    )
    await store.save_import(record, f"Record Perdix import {import_id[:8]}")
    return report


@router.post("/import/shearwater-cloud", response_model=ImportResult)
async def admin_import_shearwater_cloud(
    store: StoreDep,
    file: UploadFile = File(...),
    dry_run: bool = False,
    only: str | None = None,
    clock_offset_min: Annotated[int, Query(ge=-1440, le=1440)] = 0,
    link: Annotated[str | None, Query(pattern=cloud_import.LINK_PATTERN)] = None,
    join: Annotated[str | None, Query(pattern=cloud_import.JOIN_PATTERN)] = None,
    split: Annotated[str | None, Query(pattern=cloud_import.SPLIT_PATTERN)] = None,
) -> ImportResult:
    """Import the dives of a Shearwater Cloud export as drafts, or attach their profiles.

    The upload is the database the mobile app exports (Export (*.db)), the desktop
    ``dive_data.db``, or a ZIP holding either.
    Every dive in it is listed in ``dives`` with its status; by default the ``new`` and
    ``attach`` dives are imported, ``only`` (comma-separated computer dive numbers) limits that.
    ``clock_offset_min`` corrects the computer's clock before matching and writing, and the
    dives written with it carry a flag naming the correction. ``link`` (``673:675,672:680``)
    attaches ``new`` dives to the log dives the owner chose, and ``join`` (``13+14,37+38+39``)
    imports each group of computer dives as one dive. ``split`` (``614@1740,614@3970``) cuts a
    dive at the surface breaks starting at those seconds into parts, each its own log dive,
    with its own profile; ``link=614.2:612`` attaches a part. An attached profile fills the
    log dive's empty times, average depth and water temperature. Each imported dive's raw logs
    are kept in storage. With ``dry_run=true`` nothing is stored or written.
    """
    _upload_size(file)
    data = await file.read()
    try:
        entries = await asyncio.to_thread(_cloud_dives, data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Could not read export: {exc}") from exc

    offset = timedelta(minutes=clock_offset_min)
    for entry in entries:
        if entry.dive is not None:
            entry.dive.start += offset
            entry.dive.end = entry.dive.end + offset if entry.dive.end else None
            entry.dive.clock_offset_min = clock_offset_min
    entries.sort(key=lambda e: (cloud_import.cloud_start(e, offset) or datetime.min, e.computer_no))

    try:
        plan = cloud_import.plan(
            store,
            entries,
            offset=offset,
            only=_dive_numbers(only),
            links=cloud_import.parse_links(link),
            joins=cloud_import.parse_joins(join),
            splits=cloud_import.parse_splits(split),
        )
    except cloud_import.PlanError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    import_id = "" if dry_run else uuid4().hex
    month = computer_import.import_month()
    created: list[int] = []
    updated: list[int] = []
    rows = plan.rows
    skipped = 0
    planned = store.next_dive_number()
    first_key: str | None = None
    for unit in plan.units:
        if unit.match.status == "have":
            skipped += 1
            continue
        if not unit.imported:
            continue
        head = entries[unit.head]
        members = [entries[index] for index in unit.indices] if unit.part <= 1 else []
        stem = f"imports/{month}/{import_id}-{head.serial}"
        numbers = [member.computer_no for member in members for _ in member.blobs]
        keys = computer_import.raw_keys(stem, numbers, "swlog")
        raw = list(zip(keys, [blob for member in members for blob in member.blobs], strict=True))
        computer_start = unit.dive.start - offset
        flags = [_clock_flag(clock_offset_min, computer_start)] if clock_offset_min else []
        try:
            number = await computer_import.apply(
                store,
                unit.dive if dry_run else unit.full(entries),
                raw,
                unit.match,
                import_id=import_id,
                profile_name=_cloud_profile_name(store, head.computer_no),
                dry_run=dry_run,
                planned=planned,
                content_type="application/octet-stream",
                label=head.model or "Shearwater",
                flags=flags,
                fill_empty=True,
            )
        except KeyError:
            skipped += 1
            _clear_dive_number(rows, unit)
            continue
        if unit.part:
            rows[unit.head].parts[unit.part - 1].dive_number = number
        if unit.part <= 1:
            for index in unit.indices:
                rows[index].dive_number = number
        if unit.match.status == "attach":
            updated.append(number)
        else:
            created.append(number)
            planned += 1
        if not dry_run and raw:
            first_key = first_key or raw[0][0]

    dates = [date.fromisoformat(row.start[:10]) for row in rows if row.start]
    report = ImportResult(
        import_id=import_id,
        created=created,
        updated=updated,
        skipped=skipped,
        sites_created=0,
        dry_run=dry_run,
        dives_in_file=len(rows),
        first_date=min(dates, default=None),
        last_date=max(dates, default=None),
        dives=rows,
    )
    if dry_run:
        return report
    record = ImportRecord(
        id=import_id,
        format="shearwater-cloud",
        original_name=(file.filename or "")[:255],
        storage_key=first_key or "",
        created_at=datetime.now(UTC),
        created=created,
        updated=updated,
    )
    await store.save_import(record, f"Record Shearwater Cloud import {import_id[:8]}")
    logger.info(
        "shearwater cloud import: %d created, %d updated, %d skipped",
        len(created),
        len(updated),
        skipped,
    )
    return report


def _cloud_dives(data: bytes) -> list[CloudDive]:
    """Every dive of a Shearwater Cloud export; raises ValueError for an unusable file."""
    return list(open_export(data).dives(samples=False))


def _dive_numbers(only: str | None) -> set[int] | None:
    """The computer dive numbers of ``only=673,674``; None (also for an empty one) imports all."""
    parts = [part.strip() for part in (only or "").split(",") if part.strip()]
    return {int(part) for part in parts if part.isdigit()} if parts else None


def _clock_flag(offset_min: int, computer_start: datetime | None) -> str:
    """The review flag of a clock correction: ``time corrected by +7 h (was 07:44)``."""
    sign = "+" if offset_min > 0 else "-"
    hours, minutes = divmod(abs(offset_min), 60)
    parts = [f"{hours} h"] if hours else []
    parts += [f"{minutes} min"] if minutes else []
    was = f" (was {computer_start:%H:%M})" if computer_start else ""
    return f"time corrected by {sign}{' '.join(parts)}{was}"


def _perdix_profile_name(store: Store, computer: ShearwaterDive) -> Callable[[int], str]:
    """Profile names after the computer, ``perdix_<serial>_<number>.json``."""
    stem = f"perdix_{computer.serial}_{computer.number}"
    return lambda _number: computer_import.free_profile_name(store, stem)


def _cloud_profile_name(store: Store, computer_no: int) -> Callable[[int], str]:
    """Profile names after the log dive, ``profile_00674.json``, or with the computer number."""

    def name(number: int) -> str:
        stem = f"profile_{number:05d}"
        return computer_import.free_profile_name(store, stem, str(computer_no))

    return name


def _clear_dive_number(rows: list[ImportDiveOut], unit: cloud_import.Unit) -> None:
    """Take the log dive off the rows of a unit that was not written."""
    if unit.part:
        rows[unit.head].parts[unit.part - 1].dive_number = None
    if unit.part <= 1:
        for index in unit.indices:
            rows[index].dive_number = None


@router.get("/imports", response_model=list[ImportRecordOut])
async def admin_imports(store: StoreDep) -> list[ImportRecordOut]:
    rows = sorted(store.imports.values(), key=lambda r: r.created_at, reverse=True)
    return [
        ImportRecordOut(
            id=r.id,
            format=r.format,
            original_name=r.original_name,
            created_at=r.created_at.isoformat(),
            created=r.created,
            updated=r.updated,
            url=media_url(r.storage_key),
        )
        for r in rows
    ]
