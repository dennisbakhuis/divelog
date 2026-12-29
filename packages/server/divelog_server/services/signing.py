"""Buddies sign a dive through a mailed one-time link.

Only the owner's explicit request mails a buddy: there is no scheduler and no reminder. A
buddy is mailed once per dive; only a resend mails again, with a new link that replaces the
old one. The owner can also take a buddy's link to pass it on themselves. The link opens the
dive as visitors see it (a private one too) and signs once; the owner gets a mail when it does.
"""

import hmac
import logging
import re
import secrets
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import cast

from divelog_server.core.config import get_settings
from divelog_server.schemas.dive import AttachmentOut, DiveOut
from divelog_server.schemas.signing import (
    Signer,
    SignIn,
    SignLinkOut,
    SignPageOut,
    SignRequestsOut,
    SignSkip,
    SkipReason,
)
from divelog_server.services import buddy_notes as notes_service
from divelog_server.services import dives as dive_service
from divelog_server.services.auth import hash_token
from divelog_server.services.email import send_mail
from divelog_server.store.log_repo import ChangedError
from divelog_server.store.models import BuddyNoteRecord, DiveRecord, PersonRecord
from divelog_server.store.state import AuthState, DiveMark, SignInvite
from divelog_server.store.store import Store

logger = logging.getLogger(__name__)


class SignLinkGone(LookupError):
    """The link is unknown or expired, or no longer fits its dive."""


class AlreadySigned(RuntimeError):
    """The link was used, or the buddy's note exists already."""


class DraftDive(ValueError):
    """A draft cannot be sent for signing: the buddy would see an unfinished dive."""


@dataclass
class MailFailed(RuntimeError):
    """Some invites could not be mailed; those were rolled back, the others stand."""

    sent: list[str]
    failed: list[str] = field(default_factory=list)

    def __str__(self) -> str:
        sent = f"; sent to {', '.join(self.sent)}" if self.sent else ""
        return f"Mail to {', '.join(self.failed)} could not be sent{sent}"


@dataclass
class _Target:
    person: PersonRecord
    token: str
    token_hash: str
    replaced: dict[str, SignInvite]


def _now() -> datetime:
    return datetime.now(UTC)


def dive_invites(state: AuthState, dive: DiveRecord) -> dict[str, SignInvite]:
    """The invites of ``dive`` by person id; one per person."""
    return {i.person: i for i in state.sign_invites.values() if i.is_for(dive)}


async def mark_invites(store: Store, state: AuthState) -> None:
    """Tie the invites from before marks to the dive that has their number now.

    Runs at the start of the server, before a pull can move the numbers. An invite whose dive
    is gone or no longer names its buddy is dropped, so that it never fits a later dive; one
    whose dive cannot be read waits for the next start.
    """
    async with state.lock:
        changed = _move_invites(store, state, {})
        for token_hash, invite in list(state.sign_invites.items()):
            dive = store.dives.get(invite.dive)
            unread = dive is None and (not store.dives or store.dive_path(invite.dive).exists())
            if invite.mark is not None or unread:
                continue
            if dive is not None and invite.person in dive.people:
                invite.mark = DiveMark.of(dive)
            else:
                del state.sign_invites[token_hash]
            changed = True
        if changed:
            state.save()


def dive_of(store: Store, invite: SignInvite) -> DiveRecord | None:
    """The dive ``invite`` is for, also when its number changed.

    When the dive that has the number is another one, it is the only dive that names the buddy
    and has the mark; None when no dive or more than one does.
    """
    dive = store.dives.get(invite.dive)
    if dive is not None and invite.is_for(dive):
        return dive
    if invite.mark is None:
        return None
    dives = store.dives.values()
    fits = [d for d in dives if invite.person in d.people and invite.mark.fits(d)]
    return fits[0] if len(fits) == 1 else None


def follow_commits(store: Store, state: AuthState, before: dict[int, DiveRecord]) -> None:
    """Keep the invites with their dives when commits changed numbers or start times.

    ``before`` are the dives from before those commits. Runs without the state lock, as it does
    not wait for anything halfway; whoever holds that lock looks the dive up again after a wait.
    """
    try:
        if _move_invites(store, state, before):
            state.save()
    except Exception:
        logger.exception("the sign invites could not be moved along with their dives")


def _move_invites(store: Store, state: AuthState, before: dict[int, DiveRecord]) -> bool:
    changed = False
    for invite in state.sign_invites.values():
        if invite.mark is None:
            continue
        dive = dive_of(store, invite) or _corrected(store, invite, before)
        if dive is None or (invite.dive == dive.number and invite.mark == DiveMark.of(dive)):
            continue
        invite.dive, invite.mark = dive.number, DiveMark.of(dive)
        changed = True
    return changed


def _corrected(
    store: Store, invite: SignInvite, before: dict[int, DiveRecord]
) -> DiveRecord | None:
    """The dive with the number of ``invite`` whose start was corrected.

    Its day, duration and depth are as before, and no other new or changed dive with the buddy
    has the same ones; else it can be a dive that was put in.
    """
    dive, earlier = store.dives.get(invite.dive), before.get(invite.dive)
    if dive is None or earlier is None or not invite.is_for(earlier):
        return None
    others = [DiveMark.of(d) for number, d in before.items() if number != dive.number]
    was = (earlier.date, earlier.duration_min, earlier.max_depth_m)
    fits = [
        d
        for d in store.dives.values()
        if invite.person in d.people
        and (d.date, d.duration_min, d.max_depth_m) == was
        and not any(mark.fits(d) for mark in others)
    ]
    return dive if fits == [dive] else None


def sign_link(number: int, token: str) -> str:
    """The mailed link: the dive's own page with the token."""
    return f"{get_settings().SITE_URL.rstrip('/')}/dive/{number}?sign={token}"


def _long_date(dive: DiveRecord) -> str:
    return f"{dive.date.day} {dive.date:%B %Y}"


def invite_mail(store: Store, dive: DiveRecord, person: PersonRecord, link: str) -> tuple[str, str]:
    """Subject and text of the mail asking ``person`` to sign ``dive``."""
    settings = get_settings()
    site_name = dive_service.dive_site_name(store, dive)
    where = f" at {site_name}" if site_name else ""
    days = settings.SIGN_INVITE_DAYS
    lifetime = "1 day" if days == 1 else f"{days} days"
    subject = settings.SIGN_MAIL_SUBJECT.format(
        owner_name=settings.OWNER_NAME, site_name=settings.SITE_NAME, dive_site=site_name or ""
    )
    text = (
        f"Hi {person.first_name},\n\n"
        f"{settings.OWNER_NAME} logged a dive with you{where} on {_long_date(dive)}. "
        f"Have a look and sign it:\n\n{link}\n\n"
        "Draw your signature or a doodle with your finger or the mouse, write a few words "
        "about the dive, or do both.\n\n"
        f"The link works for {lifetime} and signs once.\n\n"
        f"-- \n{settings.SITE_NAME}\n"
    )
    return subject, text


def signed_mail(store: Store, dive: DiveRecord, note: BuddyNoteRecord) -> tuple[str, str]:
    """Subject and text of the mail telling the owner that a buddy signed ``dive``."""
    settings = get_settings()
    person = store.people.get(note.person)
    name = " ".join((person.first_name if person else note.person).split())
    site_name = dive_service.dive_site_name(store, dive)
    where = f" at {site_name}" if site_name else ""
    wrote = f"{name} wrote:\n\n{note.comment}\n\n" if note.comment else ""
    text = (
        f"{name} signed dive #{dive.number}{where} on {_long_date(dive)}.\n\n{wrote}"
        f"{settings.SITE_URL.rstrip('/')}/admin/dives/{dive.number}#buddy-notes\n\n"
        f"-- \n{settings.SITE_NAME}\n"
    )
    return f"{name} signed dive #{dive.number}", text


async def tell_owner(store: Store, number: int, note: BuddyNoteRecord) -> None:
    """Mail the owner that ``note`` was left on dive ``number``; a failure is only logged."""
    dive = store.dives.get(number)
    owner = get_settings().OWNER_EMAIL
    if dive is None or not owner:
        return
    try:
        subject, text = signed_mail(store, dive, note)
        await send_mail(owner, subject, text)
    except Exception:
        logger.exception("mail about the signature on dive #%d failed", number)


def _skip_reason(
    store: Store, dive: DiveRecord, person: PersonRecord, invite: SignInvite | None, resend: bool
) -> SignSkip | None:
    state = notes_service.request_state(store, dive, person.id, invite, _now())
    if resend and state in ("open", "expired"):
        return None if person.email else SignSkip(person=person.slug, reason="no_email")
    if state == "none":
        return None
    return SignSkip(person=person.slug, reason=cast(SkipReason, state))


async def request_signatures(
    store: Store, state: AuthState, dive: DiveRecord, people: list[str] | None, resend: bool
) -> SignRequestsOut:
    """Mail the dive's buddies a link to sign it.

    Without ``resend`` only buddies with an e-mail address who were never asked and left no
    note are mailed: ``people`` None means every buddy. With ``resend`` each named buddy gets
    a new link and the old one stops working; a buddy who signed is never mailed again.

    Raises
    ------
    DraftDive
        The dive is a draft.
    MailFailed
        A mail could not be sent; that buddy's invite is as it was before.
    """
    settings = get_settings()
    skipped: list[SignSkip] = []
    targets: list[_Target] = []
    async with state.lock:
        dive = store.dives.get(dive.number, dive)
        if dive.visibility == "draft":
            raise DraftDive(f"Dive #{dive.number} is a draft; publish it before asking buddies")
        names = list(dict.fromkeys(people if people is not None else _slugs(store, dive)))
        invites = dive_invites(state, dive)
        for name in names:
            person = notes_service.dive_person(store, dive, name)
            if person is None:
                skipped.append(SignSkip(person=name, reason="not_a_buddy"))
                continue
            skip = _skip_reason(store, dive, person, invites.get(person.id), resend)
            if skip is not None:
                skipped.append(skip)
                continue
            address = person.email or ""
            targets.append(_claim(state, dive, person, address, settings.SIGN_INVITE_DAYS))
        if targets:
            state.save()
    sent, failed = await _mail(store, dive, targets)
    if failed:
        await _roll_back(state, failed)
        raise MailFailed(sent=sent, failed=[t.person.first_name for t in failed])
    return SignRequestsOut(
        sent=sent,
        skipped=skipped,
        sign_requests=notes_service.sign_requests(store, dive, dive_invites(state, dive), _now()),
    )


async def take_link(
    store: Store, state: AuthState, dive: DiveRecord, person: PersonRecord
) -> SignLinkOut:
    """A new sign link for ``person``, for the owner to pass on; nothing is mailed.

    Only a hash of a token is kept, so an earlier link cannot be shown again: the new one
    takes its place. No address belongs to it, so it keeps working when the buddy's changes.

    Raises
    ------
    DraftDive
        The dive is a draft.
    AlreadySigned
        The buddy's note exists already.
    """
    async with state.lock:
        dive = store.dives.get(dive.number, dive)
        if dive.visibility == "draft":
            raise DraftDive(f"Dive #{dive.number} is a draft; publish it before asking buddies")
        if notes_service.note_of(dive, person.id) is not None:
            raise AlreadySigned(f"{person.first_name} signed this dive already")
        target = _claim(state, dive, person, "", get_settings().SIGN_INVITE_DAYS)
        state.save()
        invites = dive_invites(state, dive)
    return SignLinkOut(
        url=sign_link(dive.number, target.token),
        expires_at=invites[person.id].expires_at,
        sign_requests=notes_service.sign_requests(store, dive, invites, _now()),
    )


def _slugs(store: Store, dive: DiveRecord) -> list[str]:
    return [notes_service.person_slug(store, pid) for pid in dive.people]


def _claim(
    state: AuthState, dive: DiveRecord, person: PersonRecord, address: str, days: int
) -> _Target:
    """Store a new invite for ``person``, taking the place of any earlier one."""
    earlier = {
        h: i
        for h, i in state.sign_invites.items()
        if i.dive == dive.number and i.person == person.id
    }
    for token_hash in earlier:
        del state.sign_invites[token_hash]
    replaced = {h: i for h, i in earlier.items() if i.is_for(dive)}
    token = secrets.token_urlsafe(32)
    token_hash = hash_token(token)
    now = _now()
    state.sign_invites[token_hash] = SignInvite(
        dive=dive.number,
        person=person.id,
        email=address,
        created_at=now,
        expires_at=now + timedelta(days=days),
        mark=DiveMark.of(dive),
    )
    return _Target(person=person, token=token, token_hash=token_hash, replaced=replaced)


async def _mail(
    store: Store, dive: DiveRecord, targets: list[_Target]
) -> tuple[list[str], list[_Target]]:
    sent: list[str] = []
    failed: list[_Target] = []
    for target in targets:
        link = sign_link(dive.number, target.token)
        if get_settings().DEBUG:
            logger.info("sign link for %s: %s", target.person.slug, link)
        try:
            subject, text = invite_mail(store, dive, target.person, link)
            await send_mail(target.person.email or "", subject, text)
        except Exception:
            logger.exception("sign invite for dive #%d to %s failed", dive.number, target.person.id)
            failed.append(target)
            continue
        sent.append(target.person.slug)
    return sent, failed


async def _roll_back(state: AuthState, failed: list[_Target]) -> None:
    """Bring back the links that ``failed`` replaced, unless a newer link took their place."""
    async with state.lock:
        for target in failed:
            failed_one = state.sign_invites.pop(target.token_hash, None)
            if failed_one is None:
                continue
            now_at = {"dive": failed_one.dive, "mark": failed_one.mark}
            for token_hash, invite in target.replaced.items():
                state.sign_invites[token_hash] = invite.model_copy(update=now_at)
        state.save()


async def withdraw(state: AuthState, number: int, person_id: str) -> bool:
    """Drop the invite of ``person_id`` on dive ``number``; False when there is none."""
    async with state.lock:
        gone = [
            h for h, i in state.sign_invites.items() if i.dive == number and i.person == person_id
        ]
        for token_hash in gone:
            del state.sign_invites[token_hash]
        if gone:
            state.save()
    return bool(gone)


async def follow_dive(state: AuthState, previous: DiveRecord, dive: DiveRecord | None) -> None:
    """Keep the invites of a saved or deleted dive, ``previous`` before that, in step with it.

    A deleted dive (``dive`` None) takes its invites along; one with a new number or start
    moves them; a buddy taken off the dive loses theirs, so the link stops working.
    """
    async with state.lock:
        changed = False
        for token_hash, invite in list(state.sign_invites.items()):
            if dive is None:
                if invite.dive == previous.number:
                    del state.sign_invites[token_hash]
                    changed = True
            elif not invite.is_for(previous):
                continue
            elif invite.person not in dive.people:
                del state.sign_invites[token_hash]
                changed = True
            elif invite.dive != dive.number or invite.mark != DiveMark.of(dive):
                invite.dive, invite.mark = dive.number, DiveMark.of(dive)
                changed = True
        if changed:
            state.save()


@dataclass
class _Link:
    invite: SignInvite
    dive: DiveRecord
    person: PersonRecord


def _resolve(store: Store, state: AuthState, token: str) -> _Link:
    return _fitting(store, state.sign_invites.get(hash_token(token)))


def _fitting(store: Store, invite: SignInvite | None) -> _Link:
    """The invite with its dive and buddy while its link works; else :class:`SignLinkGone`."""
    if invite is None or invite.expires_at <= _now():
        raise SignLinkGone("This sign link has expired")
    dive = dive_of(store, invite)
    person = store.people.get(invite.person)
    if dive is None or dive.visibility == "draft" or person is None:
        raise SignLinkGone("This sign link has expired")
    if invite.person not in dive.people or not invite.reaches(person):
        raise SignLinkGone("This sign link has expired")
    return _Link(invite=invite, dive=dive, person=person)


def photo_pass(token_hash: str) -> str:
    """The key in the photo addresses of a sign page.

    It is derived from the stored hash of the link's token, so it stops with the link, and it
    opens photos only: neither the link nor the right to sign follows from it.
    """
    return hash_token(f"photos:{token_hash}")


def dive_of_photo_pass(store: Store, state: AuthState, given: str) -> DiveRecord | None:
    """The dive whose photos ``given`` opens, or None once its sign link stopped working."""
    for token_hash, invite in list(state.sign_invites.items()):
        if hmac.compare_digest(photo_pass(token_hash).encode(), given.encode()):
            try:
                return _fitting(store, invite).dive
            except SignLinkGone:
                return None
    return None


def _with_pass(attachment: AttachmentOut, key: str) -> AttachmentOut:
    """The attachment with addresses that open for the holder of the sign link."""
    return attachment.model_copy(
        update={
            "url": f"{attachment.url}?view={key}",
            "variants": {n: f"{url}?view={key}" for n, url in attachment.variants.items()},
        }
    )


def _photos_with_pass(text: str, attachments: list[AttachmentOut], key: str) -> str:
    """``text`` with the addresses of the attachments opened, for photos inside the story."""
    urls = {url for a in attachments for url in (a.url, *a.variants.values())}
    if not urls:
        return text
    found = re.compile(rf"(?:{'|'.join(map(re.escape, sorted(urls)))})(?![\w?])")
    return found.sub(lambda match: f"{match[0]}?view={key}", text)


def page_dive(store: Store, dive: DiveRecord) -> DiveOut:
    """The dive as the public page shows it, without links to other dives."""
    out = dive_service.dive_out(store, dive, owner=False)
    return out.model_copy(update={"same_day": [], "day_index": None})


def sign_page(store: Store, state: AuthState, token: str) -> SignPageOut:
    """What the link shows; looking never spends it.

    Raises
    ------
    SignLinkGone
        The link is unknown or expired, or no longer fits its dive.
    """
    link = _resolve(store, state, token)
    note = notes_service.note_of(link.dive, link.person.id)
    used = link.invite.used_at is not None or note is not None
    dive = page_dive(store, link.dive)
    if link.dive.visibility != "public":
        key = photo_pass(hash_token(token))
        dive.body_md = _photos_with_pass(dive.body_md, dive.attachments, key)
        dive.attachments = [_with_pass(a, key) for a in dive.attachments]
    return SignPageOut(
        state="used" if used else "open",
        signer=Signer(
            slug=link.person.slug,
            first_name=link.person.first_name,
            public_name=link.person.public_name,
        ),
        expires_at=link.invite.expires_at,
        note=notes_service.note_out(store, note) if note else None,
        dive=dive,
    )


async def sign(
    store: Store, state: AuthState, token: str, body: SignIn
) -> tuple[int, BuddyNoteRecord]:
    """Store the buddy's note on the dive and spend the link; the dive's number and the note.

    The note is written through :meth:`Store.update_dive`, under the dive lock, and committed;
    the invite is marked used under the state lock held around it, so a link signs once.

    Raises
    ------
    SignLinkGone
        The link is unknown or expired, or no longer fits its dive.
    AlreadySigned
        The link was used, or the buddy's note exists already.
    """
    async with state.lock:
        while True:
            link = _resolve(store, state, token)
            if link.invite.used_at is not None:
                raise AlreadySigned("This dive is signed already")
            try:
                note = await _write_note(store, link, body)
            except (KeyError, ChangedError):
                continue
            link.invite.used_at = _now()
            state.save()
            return link.dive.number, note


async def _write_note(store: Store, link: _Link, body: SignIn) -> BuddyNoteRecord:
    """Put the note on the dive; raises ChangedError when the dive got another number."""
    note = BuddyNoteRecord(
        person=link.person.id,
        comment=body.comment,
        strokes=body.strokes,
        signed_at=_now().replace(microsecond=0),
        public=body.public,
    )

    def change(dive: DiveRecord) -> DiveRecord:
        if _fitting(store, link.invite).dive.number != dive.number:
            raise ChangedError
        if notes_service.note_of(dive, link.person.id) is not None:
            raise AlreadySigned("This dive is signed already")
        dive.buddy_notes.append(note)
        return dive

    message = f"Add {link.person.first_name}'s note to dive #{link.dive.number}"
    await store.update_dive(link.dive.number, change, message)
    return note
