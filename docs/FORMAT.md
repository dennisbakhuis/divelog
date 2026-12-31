# Data format

A divelog instance reads two kinds of git repository: one personal **log** per diver and, optionally,
one shared **site commons** (`divelog-sites`). Both are plain files: Markdown with YAML
frontmatter for records with prose, JSON for drawings and lists. The server never needs a
database; the git history is the audit trail and the backup.

This is format **1**. The server publishes the format it reads as `format` in
`GET /api/v1/version`. Machine-readable JSON Schemas of every file type live in
[`schema/v1/`](../schema/v1) (generated with `divelog schema export schema`); this page is the
prose companion. Unknown frontmatter keys are kept on a round trip through the admin editor, so
files can carry extra fields.

Check a repository with `divelog validate <root>` (the kind comes from `divelog.yaml`); the
commons rules are listed under [Validating the commons](#validating-the-commons).

## Repository layout

```
log/                                   divelog.yaml kind: log
  divelog.yaml                         manifest: format, kind, commons source
  dives/<nnnnn>.md                     one dive per file, zero-padded number
  people/<id>.md                       buddies, guides
  trips/<slug>.md                      optional trip overrides
  gear/items.json, gear/setups.json    equipment and named setups
  profiles/<name>.json                 dive computer profiles, linked from dives
  imports/<id>.json                    record of each import run
  sites/<site_id>.md                   personal sites, overlays and forks of commons sites
  regions/<id>.md                      personal regions
  maps/drawn/<map_id>.json             personal drawn maps (<site>-p<n> on commons sites)
  maps/seed/<site_id>.json|.svg        generated sketches
  maps/reference/index.json + files    third-party reference maps, never public
  media/...                            files addressed as repo:<path>

divelog-sites/                         divelog.yaml kind: sites
  divelog.yaml
  sites/<iso3>-<slug>.md               objective site records (SiteCore)
  regions/<id>.md
  maps/drawn/<site>-<n>.json, maps/seed/
  media/sites/...                      photos, every one listed in media/manifest.json
  media/manifest.json
  redirects.yaml                       renamed site ids, old -> new
```

Media that is not in a repository (photos uploaded through the admin, logbook scans, rendered
variants, basemap tiles) lives in the media store (`MEDIA_ROOT` or an S3 bucket) and is addressed
by its storage key.

## `divelog.yaml`

```yaml
format: 1
kind: log            # log | sites
name: divelog-data
sources:             # log only: the commons this log layers on
  - kind: commons
    name: divelog-sites
    path: ../divelog-sites   # relative to the log root; COMMONS_ROOT overrides it on a server
    ref: 3f0c1a2             # commit the log was last validated against
```

## Dives: `dives/<nnnnn>.md`

Frontmatter is the dive, the body is the dive's story (Markdown). `number` is the identity and
matches the file name. Required: `number`, `date`, `duration_min`. `site` references a site id
from the merged view of log and commons. `visibility` is `public`, `private` (owner only: it
counts in no number or date a visitor gets) or `draft` (not counted). `people` lists person ids. `tanks` holds cylinders with gas and
pressures, `profiles` lists repository paths of profile files, `media` attached files,
`map_annotation` what the dive did on a site map (`map_id`, the map `revision` it was drawn
against, `route` legs `{from, to}` by node id, `turn`, `pins`, free `path`, and `parts`, see
[Overlays](#overlays-map_annotation)). Fields ending in `_raw` keep the original logbook text next to a normalised value.

`buddy_notes` holds what buddies wrote when they signed the dive through a mailed link, at
most one note per person: `person` (an id from `people`), `comment` (up to 200 characters),
`strokes` (a drawn signature or doodle: up to 60 polylines of `[x, y]` integer points in a
1000 × 400 box, up to 4000 points in all), `signed_at` (ISO 8601 with offset) and `public`
(shown on the public dive page). A note has a comment, strokes or both; a missing key reads as
`null`. Notes of people who are no longer on the dive are dropped on the next save.

```yaml
buddy_notes:
  - person: alex
    comment: Great vis, cold feet.
    strokes: [[[12, 300], [18, 290], [30, 284]], [[400, 200]]]
    signed_at: '2026-10-27T19:40:00+02:00'
    public: true
```

```markdown
---
number: 412
date: '2025-03-01'
time_in: '09:30'
duration_min: 62
max_depth_m: 18.5
water_temp_c: 24
site: mex-tortuga
people: [kim]
tags: [cave]
gas: nitrox
o2_pct: 32
tanks:
  - {cylinder: AL80, gas: nitrox, o2_pct: 32, pressure_in_bar: 210, pressure_out_bar: 70}
profiles: [profiles/shearwater_2025-03-01_0007.json]
visibility: public
---

Downstream to the halocline room.
```

**Profiles** (`profiles/*.json`) are columnar: equal-length arrays `t_s`, `depth_m` and,
optionally, `temp_c`, `ndl_min`, `tts_min`, `stop_depth_m`, plus metadata such as
`sample_interval_s`, `date`, `time_in`, `gf`, `gas_switches`. A row form
`{"samples": [{"t": 0, "d": 0.0, "temp": 24}, ...]}` is read as well.

### Overlays: `map_annotation`

What a dive did on a map stands on its own: `parts` holds the shape as it was drawn, in the
metres of the map at `revision`, so a change of the map never changes or loses it. Where it lies
on the map as it is now is worked out when it is shown; the file is not rewritten for it. The
fields below are optional and left out when not used, and an overlay without `parts` reads as
it always did.

| Field | What it holds |
| --- | --- |
| `parts` | pieces `{id, points, legs, closed}`, in the order they were dived; `id` is unique in the overlay |
| `points` | `{x, y}` with at most one of `node: id` (on a station), `edge: {from, to, at}` (on a line, `at` from 0 to 1) and `on: [ids]` (loose, tapped on these lines, areas or objects, 8 at most) |
| `legs` | only the ones that were not plain swimming: `{at, kind}`, `at` is the index of the point the leg starts at, `kind` is `scooter` or `surface` |
| `closed` | `true` for a round; the last point is not a repeat of the first |
| `turned` | `{part, point}`: the part, and the index of the point in it, where the dive turned |
| `pins` | `{id, x, y, note}` with the same anchors, and `kind`, `depth` (m), `minute` (of the dive), `ref` (a tank, photo or animal). Without `kind` it is a note; a kind a reader does not know is kept and shown as a note |
| `locator` | `{lat, lon}` of (0, 0), only with `map_id: locator`: drawn on the locator map of a site without a drawn map. It is the position of the dive's own site |

When `parts` is there, it is the truth. `route`, `turn`, `path` and `turn_at` are still written
with the nearest an older version can show: the whole lines that were dived, and the longest
free piece.

```yaml
map_annotation:
  map_id: mex-tortuga-1
  revision: 2
  route:
  - {from: ent, to: t1}
  parts:
  - id: '1'
    points:
    - {x: 0, y: 0, node: ent}
    - {x: 40, y: 0, node: t1}
    - {x: 44, y: 6}
    legs:
    - {at: 0, kind: scooter}
  turned: {part: '1', point: 2}
  pins:
  - {id: p1, x: 40, y: 0, note: Dropped the stage, node: t1, kind: stage, minute: 14}
```

A loose point follows the things it is `on`, a move of the whole map (at least 85 % of the
stations, or all but one), or the stations nearest to it when those moved together. A point inside
an area follows only when the whole area moved. When that is not clear the point stays where it
was drawn, and the dive is marked for a look. Fields a reader does not know are kept when the
overlay is saved.

`schema/v1/dive-overlay.json` is the JSON schema of `map_annotation`.
`schema/cases/overlay-placement.json` holds what an overlay looks like after a change of the
map, case by case; the server (`services/overlay_place.py`) and the kit
(`core/dive/overlay.ts`) both run it, so change the two together.

## People, trips, gear, regions

- `people/<id>.md`: `id`, `slug` (URL), `first_name`, optional `last_name`, `alias`,
  `aliases` (spellings that match on import), `display` (`alias-or-first` or
  `hidden`; visitors never see a last name), `avatar`, `media`, `notes` (private), `email` (private; where a request to sign a dive
  goes). The body is the person's bio.
- `trips/<slug>.md`: trips are derived from runs of dives abroad (see `HOME_COUNTRIES`). A
  file with `start_date` and `end_date` claims every dive in its window; one without renames,
  describes or (with `merge: [slug, ...]`) joins derived trips. Body: the trip description.
- `gear/items.json`: a list of `{id, name, category, brand, model, acquired, retired,
  notes_md, sort, media}`; `gear/setups.json`: `{id, name, description_md, sort, items}`.
- `regions/<id>.md`: `region`, `name`, `country`, `waters`; body: the region text.

## Sites: `sites/<site_id>.md`

Site ids match `^[a-z]{3}-[a-z0-9-]+$` (ISO-3 country, then a slug) and are never deleted from
the commons; a rename goes into `redirects.yaml`. A site file is one of three things:

| Origin | File | Meaning |
| --- | --- | --- |
| `log` | full record, no `extends` | a personal site, unknown to the commons |
| `commons` | `extends: commons` (or no log file) | the commons record plus a personal overlay |
| `fork` | full record with `forked_from: commons@<revision>` | a personal copy shadowing a commons id |

**Objective fields** (`SiteCore`, what a commons record carries): `site_id, name, full_name,
short_name, aliases, region, country, area, system, type, section_vocabulary, lat, lon, access
{lat, lon, note}, location_visibility (exact | region_only), water (salt | fresh | brackish),
halocline, halocline_m, summary, maps, default_map, media, sources, verified, geo_source,
revision, changelog`. The body is the neutral site description.

**Personal fields** (overlay): `notes, prices [{date, amount, currency, note}],
reference_maps, subsurface_uuid, summary_override`, a preferred `default_map`, extra `aliases`,
`maps` and `media`, and `base_revision` (the commons revision the overlay was written
against). The overlay body is shown as "My dives here" next to the commons description.

**Merge rules**: overlay fields replace, `maps`, `media` and `aliases` concatenate, objective
fields are never overridden by an overlay (that is what a fork is for).

**Versioning**: every site carries `revision` (≥ 1, default 1) and a newest-first `changelog`
of `{revision, date, author?, note}` whose revisions are unique, strictly descending and start
at `revision`. Only the server (or a `divelog` command) moves a revision: a save that changes an
objective field bumps it; preference and overlay saves do not. When the commons moves past an
overlay's `base_revision` or a fork's pin, the site is reported as stale.

Map references in `maps` and `default_map` are `drawn:<map_id>`, `seed:<site_id>` or
`reference:<file>` (reference maps are personal and never enter the commons).

A commons record:

```markdown
---
site_id: fra-ressel
name: Émergence du Ressel
region: fra-lot
country: FRA
type: cave
lat: 44.5574
lon: 1.7395
access: {lat: 44.5581, lon: 1.7402, note: Roadside on D41.}
water: fresh
summary: A resurgence of the Célé with a long sump system.
maps: [drawn:fra-ressel-1]
default_map: drawn:fra-ressel-1
sources: [https://example.org/ressel]
verified: field
geo_source: OSM node/123
revision: 2
changelog:
  - {revision: 2, date: '2026-10-01', author: Ann, note: Road-side access point}
  - {revision: 1, date: '2026-09-30', note: Imported}
---

The Ressel is a resurgence of the Célé ...
```

An overlay on it in the log:

```markdown
---
site_id: fra-ressel
extends: commons
base_revision: 2
default_map: drawn:fra-ressel-p1
maps: [drawn:fra-ressel-p1]
prices:
  - {date: '2024-06-01', amount: 12, currency: EUR, note: parking}
---

I dived it twice with my buddy.
```

## Drawn maps: `maps/drawn/<map_id>.json`

A drawing in metres in plan view, `x` east and `y` south. Commons maps are `<site>-<n>`,
personal maps `<site>-p<n>`. Fields: `version` (3),
`kind` (`stickmap` for caves, `sitemap` for open water), `title`, `north` (degrees),
`to_scale`, `nodes` (`id, x, y, type, label, depth, object_kind, left, right, color`),
`edges` (`from, to, distance, azimuth, note, style`), `areas` and `lines` (`id, kind, label,
depth, points [{x, y}]`, lines also `closed`), `notes` (where the drawing comes from),
`origin {lat, lon}` (where (0, 0) sits), `underlay` (tracing aid, never rendered), and the
record fields `id, site_id, sort, revision, changelog, updated_at`. Node ids are stable
because dives annotate routes by them: a removed id goes into `retired_nodes`, a rename into
`renamed_nodes {old: new}`, with a revision bump. The map editor and the server do this on every
save; an id leaves `retired_nodes` only when the station it belonged to comes back. A copy names the map it started from in
`copied_from: "<id>@<revision>"`: a commons map proposed from a personal one
(`"fra-ressel-p1@3"`, written by `divelog sites propose`) starts at revision 1 with one
changelog entry, and `divelog sites adopt` uses the field to find the personal maps the commons
now holds.

Optional fields, written only when they are set, so a map without them stays the same file:

| Field | On | Meaning |
| --- | --- | --- |
| `turn` | a node of type `object`, `platform` or `wreck` | degrees clockwise on the drawing, 0 up to 360; without it the sign stays upright |
| `size` | the same | the longest side in metres |
| `label_dx`, `label_dy` | nodes, areas, lines | how far the middle of the name was dragged, in metres on the drawing: from the node itself, from the middle of an area (its first point for a depth band), from the middle of a line |
| `on` | lines | per point the id of the node it is tied to, or `null`; the editor moves the point along. `points` always holds the place itself, and a missing or unknown id counts as `null` |

`object_kind` is one of the kinds in [`site-map.json`](../schema/v1/site-map.json), from `bus`
and `bicycle` to `other`. Another word of lowercase letters, digits, `_` and `-` (at most 40) is
taken for a kind of a newer version: it is shown as "Other object" and saved as it is.
`divelog validate` warns about it, since it may be a typo.

The kind `text` is only a name, with no sign: `label` is drawn centred on the node's place (moved
by `label_dx` and `label_dy` as any name), in `color` when set. `depth`, `size` and `turn` are not
drawn, and the legend does not list it. Without a `label` it shows nothing outside an editor.

```json
{
 "version": 3,
 "kind": "stickmap",
 "title": "Main line",
 "north": 0,
 "nodes": [
  {"id": "ent", "x": 0, "y": 0, "type": "entrance", "label": "Pool"},
  {"id": "t1", "x": 40, "y": 0, "type": "t", "depth": 12}
 ],
 "edges": [{"from": "ent", "to": "t1", "distance": 40, "style": "line"}],
 "areas": [],
 "lines": [],
 "notes": "Traced from the 2019 survey.",
 "origin": {"lat": 20.27748, "lon": -87.47545},
 "id": "mex-tortuga-1",
 "site_id": "mex-tortuga",
 "sort": 0,
 "revision": 2,
 "changelog": [{"revision": 2, "date": "2026-09-30", "note": "Added the T"}],
 "retired_nodes": [],
 "renamed_nodes": {},
 "copied_from": null
}
```

`divelog stickmap` (scanned cave map → stick map) and `divelog sitemap-osm` (OpenStreetMap →
open-water site map) produce these files.

## Media

A `media` entry (`MediaRef`) on a dive, site, person or gear item: `id`, `key`, `kind`
(`photo`, `scan`, ...), `mime`, `bytes`, `width`, `height`, `taken_at`, `caption`, `credit`,
`sort`, `public`, `variants` (rendered WebP sizes that exist) and `original_name`. The `key`
addresses the media store; `repo:<path>` points into the log repository and `commons:<path>`
into the commons.

Every photo in the commons is listed in `media/manifest.json` with its origin and licence; only
the licences of the validator's allowlist (CC0, CC BY, CC BY-SA, public domain mark) are
accepted and `public` must be true:

```json
{
 "media/sites/fra-ressel.jpg": {
  "source": "Wikimedia Commons",
  "page": "https://commons.wikimedia.org/wiki/File:Ressel.jpg",
  "author": "Jane Doe",
  "licence": "CC-BY-SA-4.0",
  "public": true
 }
}
```

## Licences of the commons

Structured site data is ODbL 1.0, descriptions and map artwork CC BY-SA 4.0, photos keep their
own licence from the media manifest. A log repository is private and needs no licence.

## What a server reads

A file that breaks a rule is reported to the owner and skipped; the rest loads. In both
repositories only regular files are read, never the target of a symbolic link, up to 5 MB each.
YAML has no anchors and aliases. Numbers are finite and fit 64 bits, `lat` and `lon` are on the
globe. Ids of sites, regions and maps have letters, digits, `_`, `-` and `.`, and do not start
with `-` or `.`.

Everything drawn on a map lies within 1,000 km of its zero point.

From a commons a server reads site and region files up to 50 kB and 2,000 values, and maps up to
500 kB and 30,000 values (every key, value and list counts). Together that is at most 2 MB and
100,000 values of Markdown and 10 MB and 600,000 values of maps; what comes after is skipped. A
server also skips a record in a file that does not have its id as name, a photo whose key is not `repo:media/...`, and a drawn map with a personal id or of a site
the commons does not have. A personal site that is not a fork shows no maps of a commons site with
the same id. When a photo of your own has the id of a commons photo, yours is shown.

## Validating the commons

`divelog validate --kind sites <root>` prints `path: message` per problem. Errors fail the run;
warnings (`path: warning: message`) are printed but pass unless `--strict` is given.

Rules on the tree as it is:

- ids: site ids match the pattern, name their file and are unique; drawn map ids have no
  `-p<n>`, name their file and are unique.
- references: regions, drawn and seed maps, photos (`repo:`/`commons:` files), map sites and
  underlays resolve inside the commons. `redirects.yaml` (`old: new`) points at existing sites
  in one step and never redirects a live id.
- files: no symbolic links; only photos (`.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`, `.avif`) in
  `media/` and `.json` or `.svg` in `maps/seed/`; the size limits of a server hold. Images in a text
  are files under `/media/`.
- provenance: `lat`/`lon` need a `geo_source`, unless the site is `region_only`; a body over 400 characters needs `sources`.
- licences: every media file has a `media/manifest.json` entry with an allowlisted licence and
  `public: true`; no `reference:` maps or underlays; no personal (`notes`, `prices`,
  `reference_maps`, `subsurface_uuid`) or overlay/fork keys.
- editorial: no first-person words (`I`, `my`, `we`, `our`, `us`, ...) in site summaries and
  bodies, region bodies, or drawn-map titles, notes and labels. A Roman numeral after a name
  (`Andrea I`, `Malek II`) is not a pronoun. Owner-voice phrases without a pronoun (`in the
  log`, `the workbook`, `dive(s) here`, `favourite`, `the owner's`) are warnings.
- visibility: a `location_visibility: region_only` site with more than two decimals in
  `lat`/`lon` is a warning: such records carry a coarse point only.
- node ids: ids in `retired_nodes` are not used again; `renamed_nodes` targets are nodes.

With `--base <git ref>` the working tree is also compared with that revision (commons CI passes
the pull request's base branch):

- a changed site (any objective field or the body) moves `revision` up by exactly 1 and adds a
  changelog entry at the new revision with a non-empty note, dated no earlier than the newest
  base entry; the base changelog stays unchanged below it. A revision never goes down.
- a deleted or renamed site id needs a `redirects.yaml` entry.
- a drawn map whose geometry changed (`nodes`, `edges`, `lines`, `areas`, `origin`, `north`,
  `to_scale`) is bumped the same way; title and notes edits need no bump. A node id that
  disappeared is listed in `retired_nodes` or `renamed_nodes`, and neither list loses entries.
- a deleted region or removed manifest entry that is still referenced is caught by the
  reference and licence rules above.

`divelog maps changed --base <ref>` prints the ids of drawn maps added or changed since the
ref, and `divelog maps render <map-id | file> --out <png> [--root <commons>]` draws one as a
1600 px PNG (areas, lines, edges, nodes with labels, north arrow, scale bar for maps drawn to
scale) for review.
