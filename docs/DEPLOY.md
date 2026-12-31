# Deploying divelog

One instance serves one diver: a `divelog-server` container over a checkout of the diver's log
repository (and optionally the site commons), plus a web front end. The front end is either
the reference app image from this repository or your own SvelteKit site that mounts
`@divelog/kit`. Both images are published to GHCR:

- `ghcr.io/<owner>/divelog-server:<version>`: API, admin and the `divelog` CLI, port 8000.
- the reference app image (`apps/reference/Dockerfile`), port 3000. It forwards the browser's
  `/api/v1/*` and `/media/*` requests to the server, so no reverse proxy is needed in front of
  it beyond TLS termination.

The reference app assumes it is reached over HTTPS. Served over plain HTTP, set `ORIGIN` (for
example `http://dives.lan:3000`), or SvelteKit's cross-site check refuses writes from the editor.

## Who is the visitor

Sign-in requests and signatures are limited per visitor address, so each part has to know the
proxy in front of it:

- The reference app sends the server the address it sees itself, and ignores what a visitor puts
  in `X-Forwarded-For`. Behind a TLS proxy set `ADDRESS_HEADER: X-Forwarded-For` and `XFF_DEPTH`
  (the number of proxies in front, usually `1`) on the app. Without them all visitors share one
  limit, and the app logs a warning. With them a request that does not come through the proxy
  fails.
- The server believes the proxies named in `FORWARDED_ALLOW_IPS` or `TRUSTED_PROXY_IPS`. When a
  proxy on the local network is in neither, it logs a warning and counts by the last address that
  proxy forwards, unchecked.

An IPv6 visitor is a whole /64. All visitors together get at most ten sign-in mails at once and
then one per two minutes; they all go to `OWNER_EMAIL`.

## How long a sign-in lasts

A device stays signed in until it has not been used for `SESSION_DAYS` (90), and a year after
signing in at the latest (`SESSION_MAX_DAYS`, 365). The end moves at most once a day. Both take 1
to 3650 days, and the shorter one wins. A dive or a map being edited when the sign-in ends is kept:
sign in from another tab and save again.

"Sign out everywhere" in the editor, in the Menu on a phone and behind the arrow next to "Sign out"
on a wide screen, ends the sign-in of every device and every sign-in link that is out
(`POST /api/v1/auth/logout-everywhere`). Links that ask a buddy to sign a dive keep working.
Sessions that ended and links that expired leave `STATE_DIR` with the next change to its file.

## What the server refuses

- A body over 256 KB (413). With the owner's session the admin API takes 4 MB, and the upload and
  import routes `MAX_UPLOAD_BYTES` (20 MB by default) for the whole request plus 1 MB for its
  envelope; a proxy in front of the server has to let that much through. Two uploads are received
  at a time, and more wait their turn.
- An admin write or a sign-out sent by a page of another origin (403), also from another hostname
  of the same domain. `Sec-Fetch-Site` decides, else `Origin` has to be `SITE_URL` or the host of
  the request. A program that sends neither header, such as curl, passes with a valid session.

## Volumes

| Path in the server container | What | Backed up by |
| --- | --- | --- |
| `/data/repo` | git checkout of the personal log (`DATA_ROOT`) | the git remote |
| `/data/commons` | read-only git checkout of `divelog-sites` (`COMMONS_ROOT`), optional | upstream |
| `/data/media` | media store when `STORAGE_BACKEND=local` (`MEDIA_ROOT`): uploads, scans, WebP variants, `tiles/` | your file backup, or use S3 |
| `/data/state` | sessions, magic-link tokens, invites to sign a dive, lazily rendered variants, uploads in progress (`tmp/`), the git server's key when none was given (`STATE_DIR`) | nothing; losing it signs you out and ends open sign links |

The container runs as uid 1001 and treats `/data/repo` and `/data/commons` as git safe
directories, so a checkout owned by another user on the host still works.

## docker compose

```yaml
services:
  divelog-server:
    image: ghcr.io/<owner>/divelog-server:0.10.0
    restart: unless-stopped
    environment:
      SITE_NAME: Jane's dive log
      OWNER_NAME: Jane
      OWNER_EMAIL: jane@example.org
      HOME_COUNTRIES: NLD,BEL
      SITE_URL: https://dives.example.org
      SESSION_SECRET: ${SESSION_SECRET}
      COOKIE_SECURE: "true"
      COMMONS_ROOT: /data/commons
      COMMONS_GIT_ENABLED: "true"
      GIT_AUTHOR_NAME: Jane
      GIT_AUTHOR_EMAIL: jane@example.org
      FORWARDED_ALLOW_IPS: "*"
      BACKEND_SMTP_HOST: smtp.example.org
      BACKEND_SMTP_PORT: "587"
      BACKEND_SMTP_TLS: "true"
      BACKEND_SMTP_USERNAME: dives@example.org
      BACKEND_SMTP_PASSWORD: ${SMTP_PASSWORD}
      BACKEND_SMTP_FROM: dives@example.org
    volumes:
      - ./divelog-data:/data/repo
      - ./divelog-sites:/data/commons
      - ./media:/data/media
      - state:/data/state
    secrets:
      - deploy_key

  web:
    image: ghcr.io/<owner>/divelog-reference:0.10.0
    restart: unless-stopped
    depends_on: [divelog-server]
    environment:
      DIVELOG_BACKEND_URL: http://divelog-server:8000
      DIVELOG_SITE_NAME: Jane's dive log
      DIVELOG_OWNER_NAME: Jane
      DIVELOG_SITE_URL: https://dives.example.org
      # The visitor's address, from the TLS proxy in front of this port.
      ADDRESS_HEADER: X-Forwarded-For
      XFF_DEPTH: "1"
    ports:
      - "3000:3000"

volumes:
  state:

secrets:
  deploy_key:
    file: ./deploy_key
```

`FORWARDED_ALLOW_IPS: "*"` is safe only while port 8000 is not published, as above: the only
client is the web container, whose `X-Forwarded-*` headers carry the visitor's address, host and
scheme. Every server variable, with its default, is listed in
[`packages/server/.env.example`](../packages/server/.env.example).

### Memory for photos

A photo takes far more memory while it is processed than its file has bytes. `PHOTO_MEMORY_MB`
says how much one photo may take on top of the server itself; photos are processed one at a time.
A photo that needs more is stored a little smaller (2800 or 2400 pixels long instead of 3200) when
it then fits, and else refused with the advice to save it as JPEG or make it smaller. The default
of 62 is for a container limited to 256 MB in which the server itself takes up to 198 MB. With a
larger limit, raise it by the same amount.

About how large a photo may be, in megapixels:

| `PHOTO_MEMORY_MB` | Container | JPEG | Progressive JPEG | PNG | HEIC of a phone | HEIC in one piece | WebP |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 62 (default) | 256 MB | 179 | 12 | 54 | 77 | 5 | 54 |
| 190 | 384 MB | 179 | 49 | 179 | 179 | 27 | 179 |
| 318 | 512 MB | 179 | 87 | 179 | 179 | 49 | 179 |

More than 179 megapixels is always refused, and a file over `MAX_UPLOAD_BYTES` too. Phones store a
HEIC photo as a grid of small tiles, which are read a row at a time; some programs write it in one
piece. With the default, HEIC over 51 megapixels and WebP over 5 are stored smaller than 3200
pixels. A progressive JPEG without colour subsampling may have about half of what the table says,
a lossless WebP 4 megapixels by default, a GIF 6 and a PNG with real transparency 30. A file with
more than 8 MB beside its picture, such as metadata or a colour profile, is refused, and a colour
profile over 1 MB is left out.

Where the container has a memory limit, the server also looks at what is left of it before each
photo. With too little left it waits a few seconds, then stores the photo smaller or refuses it,
and logs `photo refused: it needs … MB and the container has … MB left`. Seeing that often means
the limit is too low for the size of the log. It keeps 10 MB free, so with the server at 198 MB of
256 MB a progressive JPEG of 12 megapixels only just fits, and may be refused while other uploads
are busy. The process also gets a limit of its own while a photo is worked on, so a photo that takes
more than expected fails by itself.

The sizes of a photo in the commons are made when a visitor first asks for one. Those photos do not
wait for memory: the visitor gets a 503, and the photo is tried again after a minute. An upload goes
before them. An upload of which nothing arrives for 30 seconds ends with a 408.

Uploads and working files go to `tmp/` in `STATE_DIR`, up to about 110 MB for a short time. The
server makes that folder at the start, for its own user only, and empties it of what a crash left.
`/tmp` may therefore be a `tmpfs`, and the container `read_only`. Keep `STATE_DIR` itself on disk: in
memory those files would count as memory of the container. With a full disk an upload is refused
(507) and nothing of it is stored.

## First start

```sh
git clone git@example.org:jane/divelog-data.git
git clone https://github.com/<owner>/divelog-sites.git      # optional
docker compose run --rm divelog-server divelog validate /data/repo
docker compose up -d
curl -s https://dives.example.org/api/v1/version   # {"version": ..., "format": 1, "api": 1}
```

An empty log repository needs only a `divelog.yaml` (see [FORMAT.md](FORMAT.md)); dives
come in through the admin import (Subsurface XML, Shearwater XML) or as files. Sign in by
requesting a magic link for `OWNER_EMAIL`.

The `divelog` commands in the image (`validate`, `sites status|adopt`, `commons pull`, `tiles`,
`sitemap-osm fetch`) find the commons the way the server does: `--commons PATH` when given,
else `COMMONS_ROOT`, else the source `path` in the log's `divelog.yaml`. The compose file sets
`COMMONS_ROOT`, so no flag is needed inside the container, even when `divelog.yaml` names a path
on your own machine (`../divelog-sites`); a commons path that does not exist is an error that
names it.

```sh
docker compose exec divelog-server divelog validate /data/repo
docker compose exec divelog-server divelog sites status /data/repo
```

## Edits and backups

Every admin edit is written to the log checkout and committed; with `GIT_ENABLED=true` the
server pushes with the deploy key mounted at `GIT_SSH_KEY_PATH` (`/run/secrets/deploy_key`).
Give that key write access to the log repository only.

Over SSH the server has to know the key of the git server, or somebody in between could pose as
it and receive the private log. Mount a `known_hosts` file at `/etc/ssh/ssh_known_hosts`, or
anywhere else and name it in `GIT_SSH_KNOWN_HOSTS`; then no other key is accepted, for the log
and for a commons over SSH. Make the file with `ssh-keyscan git.example.org > known_hosts` and
compare the result with the fingerprints the git host publishes
(`ssh-keygen -lf known_hosts`):

```yaml
    volumes:
      - ./known_hosts:/etc/ssh/ssh_known_hosts:ro
```

Without such a file the first key seen is kept in `/data/state/known_hosts` and has to stay the
same; delete that file when the git host changes its key.

When a push or a pull brings in commits you made elsewhere, the server reads the changed files
before anything else is written. A rebase that was cut off when the server stopped is undone at the
next start and a pull is finished; the files as they were stay under `refs/divelog/saved`, and the
server log says so. A dive file that cannot be read is never written over: repair it in another checkout, push,
and pull from the admin bar. The git remote is the backup of the
log; the commons is upstream's. Media in `/data/media` is not in git: back it up with your
usual file backup or set `STORAGE_BACKEND=s3` with the `S3_*` variables.

## Commons sites in public lists

By default the public site list, the region pages and their maps show only the sites of your
own log: your sites, forks, and commons sites you dived. Every other commons site keeps its own
page at its URL but is listed nowhere, because the instance is a personal logbook.

| Setting | Default | What |
| --- | --- | --- |
| `PUBLIC_COMMONS_SITES` | `false` | List the commons sites you never dived as well: a logbook plus atlas |
| `PUBLIC_COMMONS_REGIONS` | empty | Comma-separated region ids the switch is limited to; empty means all |

With the switch on, those sites appear in the lists with a dive count of 0, and the kit marks
them "not dived" (a badge in the lists, a hollow marker on the region maps) and offers "Only my
dives" on the sites page. It is off by default because a commons can carry thousands of sites
that would bury your own; limit it to the regions you want to present as an atlas. The log
overview's map and stats stay about your dives either way. To show just a few, give each an overlay
in the log (`site_id`, `extends: commons`, `base_revision`): such a site is listed without the switch.

## Pulling the commons

With `COMMONS_GIT_ENABLED=true` the admin "pull" fetches the log and the commons together; a
commons checkout is never written to. Without it, update by hand and reload:

```sh
git -C divelog-sites pull --ff-only
docker compose exec divelog-server divelog sites status /data/repo   # stale overlays and forks
```

To pin what an instance was validated against, record the commons commit as `ref` in the
log's `divelog.yaml`. Sites whose commons record moved past an overlay's `base_revision` or a
fork's pin show as stale until you review them. `divelog commons pull --log /data/repo` does
the pull, the pin and the log commit in one step and lists what became stale (a commons
checkout without an upstream branch is not pulled; its local head is pinned). Review each stale
site in its editor ("Mark as reviewed") or with `POST /api/v1/admin/sites/<id>/pin`.

## Basemap tiles and other tools

The locator maps read PMTiles from `/media/tiles/`. Build them on a machine with the `pmtiles`
CLI and copy or upload the result:

```sh
docker compose run --rm divelog-server divelog tiles --dry-run
divelog tiles --log ./divelog-data --media ./media --upload   # needs pmtiles on PATH
```

Run it again after you made a site `region_only`: until then visitors get no tiles for the area
that site was in, because the edges of the area give its position away.

`divelog --help` lists the other tools: `validate [--base <ref>] [--strict]`, `schema
export|openapi`, `sites split|status|access`, `import shearwater-pnf`, `sitemap-osm`,
`stickmap`, `media fetch|upload`, `maps render|changed`.

## Upgrading

The server publishes `format` (data) and `api` (HTTP interface) majors at `/api/v1/version`;
the kit refuses a server with a different `api` major. Upgrade the server and the front end
together when either major changes, and run `divelog validate` against the log first.

### Trust stores

The images pin their base by digest, so a CA distrust (such as the eMudhra intermediate
compromise of 17 October 2026) reaches them only through a new digest and a rebuild. The
server's outbound TLS uses three stores: Debian's `ca-certificates` (`ssl`'s default context:
aiosmtplib, git over https), boto3 (pointed at the same file by `AWS_CA_BUNDLE`, because
botocore's own `cacert.pem` lags), and certifi (dev image only, through httpx). After a rebuild,
check that a forged chain is refused:

```sh
docker run --rm divelog-server:<tag> sh -c 'dpkg -s ca-certificates | grep Version; python -c "
import socket, ssl
h = \"dv-g3b-aaa-emudhra.we-have-a-problem.com\"
ssl.create_default_context().wrap_socket(socket.create_connection((h, 443), timeout=60), server_hostname=h)"'
```

It must end in `SSLCertVerificationError … unable to get local issuer certificate`; repeat
with `dv-g3b-emudhra.we-have-a-problem.com`. For the reference app:
`docker run --rm divelog-reference node -e "fetch('https://dv-g3b-emudhra.we-have-a-problem.com').then(()=>process.exit(2),e=>console.log(e.cause?.code))"`
prints a certificate error code. The probe hosts can be slow; a timeout proves nothing, so retry.
