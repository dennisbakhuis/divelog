"""Slugs and site ids, the same rules as the kit's ``core/admin/slug.ts``."""

import re
import unicodedata

SITE_ID = re.compile(r"^[a-z]{3}-[a-z0-9-]+$")
UNKNOWN_COUNTRY = "xxx"
FALLBACK_SLUG = "site"
RECORD_ID = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._-]{0,119}")


def record_id(value: str) -> str:
    """``value`` when it can name a record and its file, whichever repository it comes from.

    Letters, digits, ``_``, ``-`` and ``.``, not starting with ``-`` or ``.``, at most 120
    characters. New sites follow the stricter :data:`SITE_ID`.

    Raises
    ------
    ValueError
        Anything else, such as a path.
    """
    if not RECORD_ID.fullmatch(value):
        raise ValueError(f"{value[:80]!r} is not a valid id")
    return value


def slugify(value: str) -> str:
    """Lowercase ASCII slug: accents dropped, every other run of characters becomes one dash.

    Parameters
    ----------
    value
        Any text, e.g. a site name.

    Returns
    -------
    str
        The slug; empty when nothing ASCII is left.
    """
    ascii_value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_value.lower()).strip("-")


def site_id_for(country: str | None, name: str) -> str:
    """The id a new site gets: ``{iso3}-{slug(name)}``.

    Parameters
    ----------
    country
        ISO 3166 alpha-3 code in any case; anything else counts as unknown (``xxx``).
    name
        The site name.

    Returns
    -------
    str
        An id matching :data:`SITE_ID`.
    """
    code = (country or "").strip().lower()[:3]
    prefix = code if re.fullmatch(r"[a-z]{3}", code) else UNKNOWN_COUNTRY
    return f"{prefix}-{slugify(name) or FALLBACK_SLUG}"
