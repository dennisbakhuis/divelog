"""What ``/media`` sends, in which form, and to whom."""

import asyncio
import io
import json
import os
import threading
from collections.abc import AsyncIterator, Callable
from pathlib import Path
from typing import Any

import boto3
import pytest
import pytest_asyncio
from botocore.exceptions import ClientError
from httpx import AsyncClient
from PIL import Image

from divelog_server.api.v1 import media as media_api
from divelog_server.core.config import get_settings
from divelog_server.services import images, signing, storage
from divelog_server.services.images import PhotoTooLarge, process_image, run_photo_job
from divelog_server.store.files import read_markdown, write_json, write_markdown
from divelog_server.store.models import DiveRecord, MediaRef, SiteRecord
from divelog_server.store.state import AuthState
from divelog_server.store.store import CommonsEditError, Store

ADMIN = "/api/v1/admin"
SIGN = "/api/v1/dive/sign"
SITE = "fra-commons-only"
PHOTO = f"media/sites/{SITE}.jpg"
SCRIPT = b"<script>document.title = 'ran'</script>"


def jpeg(size: tuple[int, int] = (1000, 700), colour: str = "navy", **params: Any) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, colour).save(buf, "JPEG", **params)
    return buf.getvalue()


def stored(store: Store, key: str, data: bytes) -> str:
    """Put a file in the local media storage; its address."""
    path = store.root.parent / "media" / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return f"/media/{key}"


def in_log(store: Store, relative: str, data: bytes) -> str:
    """Put a file in the log repository; its address."""
    path = store.root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return f"/media/repo/{relative}"


async def upload(client: AsyncClient, target: str, name: str, data: bytes, **params: Any) -> Any:
    response = await client.post(
        f"{ADMIN}/{target}", params=params, files={"file": (name, data, "application/octet-stream")}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def attach(store: Store, number: int, media: MediaRef) -> None:
    def change(dive: DiveRecord) -> DiveRecord:
        dive.media.append(media)
        return dive

    await store.update_dive(number, change, "Attach")


async def set_visibility(store: Store, number: int, visibility: str) -> None:
    def change(dive: DiveRecord) -> DiveRecord:
        return dive.model_copy(update={"visibility": visibility})

    await store.update_dive(number, change, "Visibility")


# ── the form of a response ─────────────────────────────────────────────────


def assert_download(response: Any) -> None:
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/octet-stream"
    assert response.headers["content-disposition"].startswith("attachment;")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "default-src 'none'" in response.headers["content-security-policy"]


@pytest.mark.parametrize("name", ["page.html", "page.xhtml", "log.xml", "code.js", "x.html.gz"])
async def test_a_file_that_is_no_picture_is_a_download(
    owner_client: AsyncClient, store: Store, name: str
) -> None:
    assert_download(await owner_client.get(stored(store, f"imports/2026/12/{name}", SCRIPT)))
    assert (await owner_client.get(in_log(store, f"media/{name}", SCRIPT))).status_code == 404


async def test_a_commons_page_is_not_served(
    commons_root: Path, commons_client: AsyncClient
) -> None:
    (commons_root / "media" / "x.html").write_bytes(SCRIPT)
    response = await commons_client.get("/media/commons/media/x.html")
    assert response.status_code == 404


async def test_an_uploaded_page_is_a_download_for_the_owner(owner_client: AsyncClient) -> None:
    body = await upload(owner_client, "dives/1/attachments", "map.html", SCRIPT, kind="map")
    response = await owner_client.get(body["url"])
    assert_download(response)
    assert response.headers["content-disposition"].endswith(".html")


async def test_a_reference_file_is_sent_like_any_other(
    owner_client: AsyncClient, store: Store
) -> None:
    folder = store.root / "maps" / "reference" / "zeelandbrug"
    (folder / "page.html").write_bytes(SCRIPT)
    assert_download(await owner_client.get(f"{ADMIN}/files/reference/zeelandbrug/page.html"))
    (folder / "map.svg").write_bytes(b"<svg/>")
    (folder / "map.pdf").write_bytes(b"%PDF-1.7")
    kinds = {"png": "image/png", "svg": "image/svg+xml", "pdf": "application/pdf"}
    for ext, kind in kinds.items():
        shown = await owner_client.get(f"{ADMIN}/files/reference/zeelandbrug/map.{ext}")
        assert shown.headers["content-type"] == kind
        assert "content-disposition" not in shown.headers
        assert shown.headers["x-content-type-options"] == "nosniff"
        assert "default-src 'none'" in shown.headers["content-security-policy"]


async def test_a_sketch_opens_but_runs_nothing(
    commons_client: AsyncClient, client: AsyncClient, store: Store
) -> None:
    ours = in_log(store, "maps/seed/ressel.svg", b"<svg/>")
    for reply in (
        await commons_client.get(f"/media/commons/maps/seed/{SITE}.svg"),
        await client.get(ours),
    ):
        assert reply.status_code == 200
        assert reply.headers["content-type"] == "image/svg+xml"
        assert "content-disposition" not in reply.headers
        policy = reply.headers["content-security-policy"]
        assert "default-src 'none'" in policy and "script-src" not in policy
        assert policy.endswith("; sandbox")
        assert "style-src 'unsafe-inline'" in policy
        assert reply.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize(
    ("name", "kind"),
    [("a.pdf", "application/pdf"), ("a.mp4", "video/mp4"), ("a.mov", "video/quicktime")],
)
async def test_a_pdf_and_a_video_open_in_their_viewer(
    owner_client: AsyncClient, store: Store, name: str, kind: str
) -> None:
    """Browsers block their PDF viewer in a sandbox; Safari asks a video for two bytes first."""
    url = stored(store, f"2026/12/{name}", bytes(range(100)))
    first = await owner_client.get(url, headers={"Range": "bytes=0-1"})
    assert first.status_code == 206
    assert first.headers["content-range"] == "bytes 0-1/100"
    assert first.headers["content-type"] == kind
    assert "content-disposition" not in first.headers
    assert "sandbox" not in first.headers["content-security-policy"]
    assert first.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("name", ["nl.pmtiles", "assets/fonts/0-255.pbf", "assets/sprite.json"])
async def test_tile_files_are_no_downloads(client: AsyncClient, store: Store, name: str) -> None:
    response = await client.get(stored(store, f"tiles/{name}", b"{}"))
    assert response.status_code == 200
    assert "content-disposition" not in response.headers
    assert response.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("path", ["scans/x%00.jpg", "tiles/./a.json", "tiles//a.json", "../a.json"])
async def test_an_address_in_another_spelling_is_not_found(
    owner_client: AsyncClient, store: Store, path: str
) -> None:
    stored(store, "tiles/a.json", b"{}")
    response = await owner_client.get(f"/media/{path.replace('/./', '/%2E/')}")
    assert response.status_code == 404


# ── who gets a file ────────────────────────────────────────────────────────


@pytest.fixture
def links(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The tokens of the sign links that were mailed."""
    tokens: list[str] = []

    async def fake_send(to: str, subject: str, text: str) -> None:
        tokens.append(text.split("?sign=")[1].split()[0])

    monkeypatch.setattr(signing, "send_mail", fake_send)
    return tokens


async def invite(client: AsyncClient, store: Store, number: int, *people: str) -> None:
    def change(dive: DiveRecord) -> DiveRecord:
        dive.people = list(people)
        return dive

    await store.update_dive(number, change, "Buddies")
    response = await client.post(f"{ADMIN}/dives/{number}/sign-requests", json={})
    assert response.status_code == 200, response.text


async def page_photo(client: AsyncClient, token: str) -> Any:
    page = await client.get(f"{SIGN}/{token}")
    assert page.status_code == 200, page.text
    return page.json()["dive"]["attachments"][0]


@pytest.mark.parametrize("visibility", ["private", "draft"])
async def test_photos_follow_the_visibility_of_their_dive(
    owner_client: AsyncClient, client: AsyncClient, store: Store, visibility: str
) -> None:
    photo = await upload(owner_client, "dives/1/attachments", "a.jpg", jpeg())
    urls = [photo["url"], *photo["variants"].values()]
    assert [(await client.get(u)).status_code for u in urls] == [200] * len(urls)
    await set_visibility(store, 1, visibility)
    assert [(await client.get(u)).status_code for u in urls] == [404] * len(urls)
    kept = await owner_client.get(photo["url"])
    assert kept.status_code == 200
    assert kept.headers["cache-control"] == "private, no-store"


async def test_the_sign_page_of_a_private_dive_shows_its_photos(
    owner_client: AsyncClient, client: AsyncClient, store: Store, links: list[str]
) -> None:
    plain = await upload(owner_client, "dives/3/attachments", "a.jpg", jpeg())
    await invite(owner_client, store, 3, "kim_de_boer")
    photo = await page_photo(client, links[0])
    for url in (photo["url"], *photo["variants"].values()):
        shown = await client.get(url)
        assert shown.status_code == 200, url
        assert shown.headers["content-type"].startswith("image/")
        assert shown.headers["cache-control"] == "private, no-store"
        assert links[0] not in url
    assert (await client.get(plain["url"])).status_code == 404
    key = photo["url"].split("view=")[1]
    assert (await client.get(f"{SIGN}/{key}")).status_code == 410
    assert (await client.get(f"{plain['url']}?view={links[0]}")).status_code == 404
    assert (await client.get(f"{plain['url']}?view=%C3%A9")).status_code == 404


async def test_the_key_of_a_sign_page_opens_only_what_the_page_shows(
    owner_client: AsyncClient, client: AsyncClient, store: Store, links: list[str]
) -> None:
    await upload(owner_client, "dives/3/attachments", "a.jpg", jpeg())
    private = await upload(owner_client, "dives/3/attachments", "b.jpg", jpeg(), public=False)
    await upload(owner_client, "dives/2/attachments", "c.jpg", jpeg())
    await set_visibility(store, 2, "private")
    other = store.dives[2].media[-1].key
    raw = stored(store, "imports/2026/12/a.xml", b"<dive/>")
    await invite(owner_client, store, 3, "kim_de_boer")
    key = (await page_photo(client, links[0]))["url"].split("?")[1]
    for url in (private["url"], f"/media/{other}", raw, "/media/scans/divelog_00001.jpg"):
        assert (await client.get(f"{url}?{key}")).status_code == 404, url


async def test_the_photos_close_with_the_sign_link(
    owner_client: AsyncClient,
    client: AsyncClient,
    store: Store,
    state: AuthState,
    links: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await upload(owner_client, "dives/3/attachments", "a.jpg", jpeg())
    await invite(owner_client, store, 3, "kim_de_boer")
    url = (await page_photo(client, links[0]))["url"]
    assert (await client.get(url)).status_code == 200

    await set_visibility(store, 3, "draft")
    assert (await client.get(url)).status_code == 404
    await set_visibility(store, 3, "private")
    assert (await client.get(url)).status_code == 200

    invited = next(iter(state.sign_invites.values()))
    monkeypatch.setattr(signing, "_now", lambda: invited.expires_at)
    assert (await client.get(url)).status_code == 404
    monkeypatch.undo()

    withdrawn = await owner_client.delete(f"{ADMIN}/dives/3/sign-requests/kim")
    assert withdrawn.status_code < 300, withdrawn.text
    assert (await client.get(url)).status_code == 404


async def test_a_photo_on_two_dives_is_public_while_one_shows_it(
    client: AsyncClient, store: Store
) -> None:
    url = stored(store, "shared/a.jpg", jpeg())
    await attach(store, 3, MediaRef(id="on-private", key="shared/a.jpg"))
    assert (await client.get(url)).status_code == 404
    await attach(store, 2, MediaRef(id="on-public", key="shared/a.jpg"))
    assert (await client.get(url)).status_code == 200
    await attach(store, 1, MediaRef(id="kept-private", key="shared/a.jpg", public=False))
    assert (await client.get(url)).status_code == 404


async def test_the_avatar_of_a_hidden_person_is_the_owners(
    owner_client: AsyncClient, client: AsyncClient, store: Store
) -> None:
    avatar = await upload(owner_client, "people/kim_de_boer/avatar", "me.jpg", jpeg())
    url = avatar["variants"]["avatar"]
    assert (await client.get(url)).status_code == 200
    person = store.people["kim_de_boer"].model_copy(update={"display": "hidden"})
    await store.save_person(person, "Hide Kim")
    assert (await client.get(url)).status_code == 404
    assert (await owner_client.get(url)).status_code == 200


async def test_a_log_file_needs_a_record_that_shows_it(
    owner_client: AsyncClient, client: AsyncClient, store: Store
) -> None:
    url = in_log(store, "media/dives/a.jpg", jpeg())
    sketch = in_log(store, "maps/seed/ressel.svg", b"<svg/>")
    assert (await client.get(url)).status_code == 404
    assert (await owner_client.get(url)).headers["cache-control"] == "private, no-store"
    await attach(store, 1, MediaRef(id="in-log", key="repo:media/dives/a.jpg"))
    assert (await client.get(url)).status_code == 200
    assert (await client.get(sketch)).status_code == 200
    removed = await owner_client.delete(f"{ADMIN}/attachments/in-log")
    assert removed.status_code == 204
    assert (await client.get(url)).status_code == 404


async def test_a_log_file_marked_private_stays_private(
    owner_client: AsyncClient, client: AsyncClient, store: Store
) -> None:
    by_record = in_log(store, "media/a.jpg", jpeg())
    by_manifest = in_log(store, "media/sites/b.jpg", jpeg())
    write_json(store.root / "media" / "manifest.json", {"media/sites/b.jpg": {"public": False}})
    await attach(store, 1, MediaRef(id="a", key="repo:media/a.jpg", public=False))
    await attach(store, 1, MediaRef(id="b", key="repo:media/sites/b.jpg"))
    assert (await owner_client.get("/media/repo/media/manifest.json")).status_code == 404
    for url in (by_record, by_manifest):
        assert (await client.get(url)).status_code == 404, url
        assert (await owner_client.get(url)).status_code == 200, url


async def test_a_sign_page_shows_a_photo_kept_in_the_log(
    owner_client: AsyncClient, client: AsyncClient, store: Store, links: list[str]
) -> None:
    in_log(store, "media/dives/a.jpg", jpeg())
    await attach(store, 3, MediaRef(id="in-log", key="repo:media/dives/a.jpg", mime="image/jpeg"))
    await invite(owner_client, store, 3, "kim_de_boer")
    url = (await page_photo(client, links[0]))["url"]
    assert (await client.get(url)).status_code == 200
    assert (await client.get(url.split("?")[0])).status_code == 404


# ── the commons beside the log ─────────────────────────────────────────────


def commons_photo(root: Path, **entry: Any) -> None:
    """Give the commons fixture site one more photo entry."""
    path = root / "sites" / f"{SITE}.md"
    meta, body = read_markdown(path)
    meta["media"].append(entry)
    write_markdown(path, meta, body)


async def test_a_commons_record_has_no_say_over_the_owners_files(
    commons_root: Path, commons_client: AsyncClient, commons_owner_client: AsyncClient, store: Store
) -> None:
    photo = await upload(commons_owner_client, "dives/1/attachments", "a.jpg", jpeg())
    commons_photo(commons_root, id=photo["id"], key=store.dives[1].media[-1].key, public=False)
    raw = stored(store, "imports/2026/12/a.xml", b"<dive/>")
    commons_photo(commons_root, id="raw", key="imports/2026/12/a.xml", public=True)
    store.load()
    assert (await commons_client.get(photo["url"])).status_code == 200
    assert (await commons_client.get(raw)).status_code == 404
    assert store.media_owner[photo["id"]] == ("dive", 1)
    key = store.dives[1].media[-1].key
    assert store.media_referrers(key) == [("dive", 1)]
    gone = await commons_owner_client.delete(f"{ADMIN}/attachments/{photo['id']}")
    assert gone.status_code == 204
    assert (await commons_owner_client.get(photo["url"])).status_code == 404


async def test_a_refused_delete_keeps_the_file(
    owner_client: AsyncClient, store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    photo = await upload(owner_client, "sites/ressel/attachments", "a.jpg", jpeg())

    async def refuse(record: SiteRecord, message: str, **kwargs: Any) -> SiteRecord:
        raise CommonsEditError("commons site; fork to edit")

    monkeypatch.setattr(store, "save_site", refuse)
    assert (await owner_client.delete(f"{ADMIN}/attachments/{photo['id']}")).status_code == 422
    assert (await owner_client.get(photo["url"])).status_code == 200


async def test_deleting_a_site_photo_deletes_its_files(owner_client: AsyncClient) -> None:
    photo = await upload(owner_client, "sites/ressel/attachments", "a.jpg", jpeg())
    assert (await owner_client.delete(f"{ADMIN}/attachments/{photo['id']}")).status_code == 204
    for url in (photo["url"], *photo["variants"].values()):
        assert (await owner_client.get(url)).status_code == 404


# ── map tiles ──────────────────────────────────────────────────────────────


@pytest.fixture
def tiles(store: Store) -> dict[str, Any]:
    """A tile index over an exact site and one that is ``region_only``, with the archives."""
    index = {
        "attribution": "OSM",
        "world": {"file": "world.pmtiles", "maxzoom": 7},
        "archives": [
            {"file": "nld.pmtiles", "bbox": [1, 2, 3, 4], "sites": ["zeelandbrug"]},
            {"file": "fra.pmtiles", "bbox": [1.4, 44, 1.6, 44.2], "sites": ["secret"]},
        ],
    }
    stored(store, "tiles/index.json", json.dumps(index).encode())
    for name in ("world", "nld", "fra", "old"):
        stored(store, f"tiles/{name}.pmtiles", b"tiles")
    return index


async def test_tiles_of_a_hidden_site_are_the_owners(
    owner_client: AsyncClient, client: AsyncClient, tiles: dict[str, Any]
) -> None:
    public = await client.get("/media/tiles/index.json")
    assert public.headers["cache-control"] == "no-cache"
    assert public.json() == {**tiles, "archives": tiles["archives"][:1]}
    assert (await owner_client.get("/media/tiles/index.json")).json() == tiles
    replies = {
        name: (await client.get(f"/media/tiles/{name}.pmtiles")).status_code
        for name in ("world", "nld", "fra", "old")
    }
    assert replies == {"world": 200, "nld": 200, "fra": 404, "old": 404}
    assert (await owner_client.get("/media/tiles/fra.pmtiles")).status_code == 200


async def test_hiding_a_site_takes_its_tiles_away_at_once(
    owner_client: AsyncClient, client: AsyncClient, store: Store, tiles: dict[str, Any]
) -> None:
    assert (await client.get("/media/tiles/nld.pmtiles")).status_code == 200
    site = store.sites["zeelandbrug"].model_copy(update={"location_visibility": "region_only"})
    await store.save_site(site, "Hide")
    assert (await client.get("/media/tiles/nld.pmtiles")).status_code == 404
    assert (await client.get("/media/tiles/index.json")).json()["archives"] == []


# ── a bucket ───────────────────────────────────────────────────────────────


class Body:
    """A bucket's response body that counts what was read from it."""

    def __init__(self, data: bytes, reads: list[int]) -> None:
        self.data = io.BytesIO(data)
        self.reads = reads
        self.closed = False

    def read(self, amount: int | None = None) -> bytes:
        part = self.data.read(-1 if amount is None else amount)
        self.reads.append(len(part))
        return part

    def close(self) -> None:
        self.closed = True


class Bucket:
    """The part of the boto3 S3 client the storage uses, over a dict."""

    exceptions = boto3.client(
        "s3", region_name="x", aws_access_key_id="x", aws_secret_access_key="x"
    ).exceptions

    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}
        self.reads: list[int] = []
        self.gets: list[str] = []

    def put_object(self, *, Key: str, Body: bytes, **_: Any) -> None:
        self.files[Key] = Body

    def head_object(self, *, Key: str, **_: Any) -> dict[str, Any]:
        return {"ContentLength": len(self.files[Key])}

    def get_object(self, *, Key: str, Range: str | None = None, **_: Any) -> dict[str, Any]:
        self.gets.append(Key)
        if Key not in self.files:
            raise self.exceptions.NoSuchKey({"Error": {"Code": "NoSuchKey"}}, "GetObject")
        data = self.files[Key]
        if Range is None:
            return {"ContentLength": len(data), "Body": Body(data, self.reads)}
        first, _, last = Range.removeprefix("bytes=").partition("-")
        start = int(first) if first else max(0, len(data) - int(last))
        if start >= len(data):
            raise ClientError({"Error": {"Code": "InvalidRange"}}, "GetObject")
        end = min(int(last), len(data) - 1) if first and last else len(data) - 1
        part = data[start : end + 1]
        return {
            "ContentLength": len(part),
            "ContentRange": f"bytes {start}-{end}/{len(data)}",
            "Body": Body(part, self.reads),
        }


@pytest_asyncio.fixture
async def bucket(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[Bucket]:
    monkeypatch.setenv("STORAGE_BACKEND", "s3")
    monkeypatch.setenv("S3_BUCKET", "b")
    monkeypatch.setenv("S3_REGION", "x")
    monkeypatch.setenv("S3_ENDPOINT", "http://s3.invalid")
    monkeypatch.setenv("S3_ACCESS_KEY", "x")
    monkeypatch.setenv("S3_SECRET_KEY", "x")
    get_settings.cache_clear()
    storage.reset_storage()
    fake = Bucket()
    backend = storage.get_storage()
    assert isinstance(backend, storage.S3Storage)
    monkeypatch.setattr(backend, "client", fake)
    yield fake
    storage.reset_storage()


TILE = bytes(range(256)) * 8192


@pytest.mark.parametrize("header", [None, "bytes=0-", "bytes=0-99999999999", "bytes=5-2", "x"])
async def test_a_large_file_in_a_bucket_is_read_in_small_parts(
    client: AsyncClient, bucket: Bucket, header: str | None
) -> None:
    bucket.files["tiles/nl.pmtiles"] = TILE
    headers = {"Range": header} if header else {}
    response = await client.get("/media/tiles/nl.pmtiles", headers=headers)
    assert response.content == TILE
    assert response.headers["content-length"] == str(len(TILE))
    assert response.headers["accept-ranges"] == "bytes"
    assert max(bucket.reads) <= 256 * 1024
    if header and header.startswith("bytes=0"):
        assert response.status_code == 206
        assert response.headers["content-range"] == f"bytes 0-{len(TILE) - 1}/{len(TILE)}"
    else:
        assert response.status_code == 200


async def test_a_bucket_serves_ranges(client: AsyncClient, bucket: Bucket) -> None:
    bucket.files["tiles/nl.pmtiles"] = TILE
    url = "/media/tiles/nl.pmtiles"
    part = await client.get(url, headers={"Range": "bytes=8-15"})
    assert (part.status_code, part.content) == (206, TILE[8:16])
    assert part.headers["content-range"] == f"bytes 8-15/{len(TILE)}"
    assert part.headers["x-content-type-options"] == "nosniff"
    tail = await client.get(url, headers={"Range": "bytes=-4"})
    assert (tail.status_code, tail.content) == (206, TILE[-4:])
    beyond = await client.get(url, headers={"Range": f"bytes={len(TILE)}-"})
    assert beyond.status_code == 416
    assert beyond.headers["content-range"] == f"bytes */{len(TILE)}"
    assert (await client.get("/media/tiles/none.json")).status_code == 404


async def test_a_bucket_follows_the_same_rules(
    owner_client: AsyncClient, client: AsyncClient, bucket: Bucket, store: Store
) -> None:
    bucket.files["imports/a.xml"] = b"<dive/>"
    assert (await client.get("/media/imports/a.xml")).status_code == 404
    assert_download(await owner_client.get("/media/imports/a.xml"))
    index = {"archives": [{"file": "f.pmtiles", "sites": ["secret"]}, {"file": "n.pmtiles"}]}
    bucket.files["tiles/index.json"] = json.dumps(index).encode()
    bucket.files["tiles/f.pmtiles"] = bucket.files["tiles/n.pmtiles"] = b"tiles"
    assert (await client.get("/media/tiles/f.pmtiles")).status_code == 404
    assert (await client.get("/media/tiles/n.pmtiles")).status_code == 200
    assert (await client.get("/media/tiles/index.json")).json() == {
        "archives": [{"file": "n.pmtiles"}]
    }
    assert bucket.gets.count("tiles/index.json") == 1


# ── photos ─────────────────────────────────────────────────────────────────


def test_a_comment_in_a_photo_is_dropped() -> None:
    processed = process_image(jpeg(comment=b"at 44.1, 1.5"))
    assert b"44.1" not in processed.original
    assert not any(b"44.1" in blob for blob in processed.variants.values())


def refuse_to_decode(*args: Any, **kwargs: Any) -> None:
    raise AssertionError("decoded")


def test_a_photo_with_too_many_pixels_is_not_decoded(monkeypatch: pytest.MonkeyPatch) -> None:
    buf = io.BytesIO()
    Image.new("1", (8000, 7000)).save(buf, "PNG")
    monkeypatch.setattr("PIL.ImageFile.ImageFile.load", refuse_to_decode)
    with pytest.raises(PhotoTooLarge):
        process_image(buf.getvalue())
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 1_000_000)
    with pytest.raises(PhotoTooLarge):
        process_image(buf.getvalue())


async def test_an_upload_with_too_many_pixels_is_refused(
    owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(images, "MAX_PIXELS", 100_000)
    response = await owner_client.post(
        f"{ADMIN}/dives/1/attachments", files={"file": ("a.jpg", jpeg(), "image/jpeg")}
    )
    assert response.status_code == 400
    assert "too many pixels" in response.json()["detail"]


def test_a_large_jpeg_is_decoded_at_half_its_size(monkeypatch: pytest.MonkeyPatch) -> None:
    exif = Image.Exif()
    exif[274] = 6
    data = jpeg((8064, 6048), exif=exif)
    decoded: list[tuple[int, int]] = []
    real = Image.core.new

    def recording(mode: str, size: tuple[int, int], *args: Any) -> Any:
        decoded.append(size)
        return real(mode, size, *args)

    monkeypatch.setattr(Image.core, "new", recording)
    processed = process_image(data)
    assert (processed.width, processed.height) == (2400, 3200)
    assert decoded and max(w * h for w, h in decoded) <= 4032 * 3024


async def test_photo_jobs_run_one_at_a_time() -> None:
    running = 0
    most = 0
    lock = threading.Lock()
    first = threading.Event()

    def job() -> None:
        nonlocal running, most
        with lock:
            running += 1
            most = max(most, running)
        first.wait(0.05)
        with lock:
            running -= 1

    await asyncio.gather(*(run_photo_job(job) for _ in range(4)))
    assert most == 1


@pytest.fixture
def renders(monkeypatch: pytest.MonkeyPatch) -> list[threading.Thread]:
    """The threads in which commons photos were rendered, one entry per render."""
    threads: list[threading.Thread] = []
    real: Callable[..., Any] = media_api.process_image

    def counting(*args: Any, **kwargs: Any) -> Any:
        threads.append(threading.current_thread())
        return real(*args, **kwargs)

    monkeypatch.setattr(media_api, "process_image", counting)
    return threads


async def test_a_variant_a_photo_does_not_have_is_worked_out_once(
    commons_client: AsyncClient, renders: list[threading.Thread]
) -> None:
    url = f"/media/commons/media/sites/{SITE}-w1600.webp"
    assert [(await commons_client.get(url)).status_code for _ in range(3)] == [404] * 3
    assert len(renders) == 1


async def test_a_photo_that_cannot_be_read_is_tried_once(
    commons_root: Path, commons_client: AsyncClient, renders: list[threading.Thread]
) -> None:
    (commons_root / PHOTO).write_bytes(jpeg()[:2000])
    url = f"/media/commons/media/sites/{SITE}-thumb.webp"
    assert [(await commons_client.get(url)).status_code for _ in range(3)] == [404] * 3
    assert len(renders) == 1


async def test_parallel_requests_render_a_photo_once(
    commons_client: AsyncClient, renders: list[threading.Thread]
) -> None:
    names = ["thumb", "w800"] * 3
    replies = await asyncio.gather(
        *(commons_client.get(f"/media/commons/media/sites/{SITE}-{n}.webp") for n in names)
    )
    assert [r.status_code for r in replies] == [200] * len(names)
    assert len(renders) == 1
    assert renders[0].name.startswith("photo")


async def test_a_smaller_photo_takes_all_old_variants_away(
    commons_root: Path, commons_client: AsyncClient
) -> None:
    photo = commons_root / PHOTO
    photo.write_bytes(jpeg((2000, 1400), "red"))
    url = f"/media/commons/media/sites/{SITE}"
    assert (await commons_client.get(f"{url}-w1600.webp")).status_code == 200
    photo.write_bytes(jpeg((700, 500), "blue"))
    later = photo.stat().st_mtime_ns + 1_000_000_000
    os.utime(photo, ns=(later, later))
    assert (await commons_client.get(f"{url}-w1600.webp")).status_code == 404
    assert (await commons_client.get(f"{url}-thumb.webp")).status_code == 200


async def test_a_photo_replaced_during_a_render_is_rendered_again(
    commons_root: Path, commons_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    photo = commons_root / PHOTO
    photo.write_bytes(jpeg((1000, 700), "red"))
    os.utime(photo, ns=(1_000_000_000, 1_000_000_000))
    real = media_api.process_image

    def slow(data: bytes, **kwargs: Any) -> Any:
        photo.write_bytes(jpeg((1000, 700), "blue"))
        os.utime(photo, ns=(2_000_000_000, 2_000_000_000))
        return real(data, **kwargs)

    monkeypatch.setattr(media_api, "process_image", slow)
    url = f"/media/commons/media/sites/{SITE}-thumb.webp"
    await commons_client.get(url)
    monkeypatch.setattr(media_api, "process_image", real)
    with Image.open(io.BytesIO((await commons_client.get(url)).content)) as shown:
        red, _, blue = shown.convert("RGB").getpixel((10, 10))
    assert blue > 200 > red
