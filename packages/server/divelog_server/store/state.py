"""Server state outside the data repository, in one JSON file.

Sessions, magic-link tokens and the invites buddies got to sign a dive.
"""

import asyncio
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Self

from pydantic import BaseModel, Field

from divelog_server.store.files import read_json, write_json
from divelog_server.store.models import DiveRecord, PersonRecord


class AdminSession(BaseModel):
    token_hash: str
    email: str
    created_at: datetime
    expires_at: datetime
    last_seen_at: datetime
    user_agent: str = ""
    revoked_at: datetime | None = None


class MagicToken(BaseModel):
    token_hash: str
    email: str
    created_at: datetime
    expires_at: datetime
    used_at: datetime | None = None


class DiveMark(BaseModel):
    """What tells a dive from the others when the numbers of the log move.

    That is the moment it started. A dive without a time is known by its day, duration and
    depth, so that an import may fill in the time.
    """

    day: date
    time_in: str | None = None
    duration_min: float
    max_depth_m: float

    @classmethod
    def of(cls, dive: DiveRecord) -> Self:
        """The mark of ``dive`` as it is now."""
        return cls(
            day=dive.date,
            time_in=dive.time_in,
            duration_min=dive.duration_min,
            max_depth_m=dive.max_depth_m,
        )

    def fits(self, dive: DiveRecord) -> bool:
        """Whether this is the mark of ``dive``."""
        if self.day != dive.date:
            return False
        if self.time_in is not None:
            return self.time_in == dive.time_in
        return (self.duration_min, self.max_depth_m) == (dive.duration_min, dive.max_depth_m)


class SignInvite(BaseModel):
    """A mailed link asking person ``person`` (an id) to sign dive ``dive``.

    ``mark`` says which dive that number was; an invite without one opens nothing. ``email``
    is the address the link was mailed to, empty for a link the owner passed on themselves.

    Kept after it expired or was used, so the editor can say who was asked and nobody is
    mailed twice by accident, until the dive is deleted or the owner resends or withdraws.
    """

    dive: int
    person: str
    email: str
    created_at: datetime
    expires_at: datetime
    used_at: datetime | None = None
    mark: DiveMark | None = None

    def is_for(self, dive: DiveRecord) -> bool:
        """Whether the invite is for ``dive``, not only for the number it has now."""
        return self.dive == dive.number and self.mark is not None and self.mark.fits(dive)

    def reaches(self, person: PersonRecord) -> bool:
        """Whether a mailed link went to the address ``person`` has now."""
        now = (person.email or "").strip().casefold()
        return not self.email or self.email.strip().casefold() == now


class AuthFile(BaseModel):
    sessions: dict[str, AdminSession] = Field(default_factory=dict)
    tokens: dict[str, MagicToken] = Field(default_factory=dict)
    sign_invites: dict[str, SignInvite] = Field(default_factory=dict)


class AuthState:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.lock = asyncio.Lock()
        self.data = AuthFile()
        if path.exists():
            self.data = AuthFile.model_validate(read_json(path))

    @property
    def sessions(self) -> dict[str, AdminSession]:
        return self.data.sessions

    @property
    def tokens(self) -> dict[str, MagicToken]:
        return self.data.tokens

    @property
    def sign_invites(self) -> dict[str, SignInvite]:
        """Invites to sign a dive by the hash of their token, expired and used ones included."""
        return self.data.sign_invites

    def save(self) -> None:
        """Persist, dropping expired tokens and sessions (not sign invites) on the way out."""
        now = datetime.now(UTC)
        self.data.tokens = {k: t for k, t in self.data.tokens.items() if t.expires_at > now}
        self.data.sessions = {
            k: s
            for k, s in self.data.sessions.items()
            if s.expires_at > now and s.revoked_at is None
        }
        write_json(self.path, self.data.model_dump(mode="json"))
