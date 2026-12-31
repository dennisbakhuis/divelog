# Changelog

`@divelog/kit` and `divelog-server` share version numbers. API major and data format stay at 1
unless a section says otherwise.

## 0.10.1 — clearer messages in the dive form (31 December 2026)

- Kit: leaving the dive form without saving leaves no backup behind, so it does not offer unsaved
  changes that were thrown away.
- Kit: a value the server refuses is explained in plain words at its field ("Enter a whole number",
  "Enter 100 or less") and no longer in the words of the validator. The dive form checks that the
  O₂ and He percentages are whole numbers of 0 to 100 before it saves.
- Kit: a site without dives shows no deepest dive, and the caption of a scanned logbook page is below
  the picture.
- Server: a shared site that has a file in the log (an overlay) is listed, dived or not.

## 0.10.0 — plain texts and a picture spot (31 December 2026)

- Kit: `DivelogProvider` takes an optional `logIntro` snippet for the header of the log page. From
  1024 px it stands beside the heading, below that under it. Without it the page is unchanged.
- Kit: the public pages have plain headings and shorter default texts. The log page is "Dive log"
  with the sections "Charts" and "Map and filters", the buddies page is "Dive buddies" and the gear
  page "Dive gear". `copy` in the config has `logTitle` and `peopleTitle` next to the ledes. The
  default ledes, the descriptions for search engines and the texts of the home tile are rewritten
  (`docs/KIT.md`). A site that set its own `copy` keeps it.
- Kit: the buddies page is a table with name, dives, time, countries and the years of the first
  and last dive. The headings Name, Dives and Last sort it, with the same `?sort=` values as before.
  The tiles with initials are gone, here and on the dive and buddy pages. A photo still shows.
- Kit: the log page shows three charts (dives per year, max depth, dive types) and keeps the other
  six under "More charts". "Rhythm" is called "Activity". The charts have no frame of their own.
- Kit: numbers no longer count up, in the stats of the log page, the charts and the home tile.
  `counter` is still exported.
- Kit: the gear page shows a dive count only where there is one, and "not in the log yet" is gone.
  Items without a photo have no frame.
- Kit: the line that says where a record came from ("from dive computer (record #653); never
  logged on paper") is shown to the signed-in owner only. A body that is only "paper entry left
  incomplete; filled from dive computer (…)" counts as such a line too. No file changes.

## 0.9.0 — new map and overlay editors (31 December 2026)

- Kit: a drawn map keeps to its frame. In Chrome a tall, thin cave could make it more than 3,000
  pixels high. The N of the north arrow stays in view, and the compass makes way for what is under it.
- Kit: entries, cave entrances and wrecks keep their names on a small map, arrows are spread evenly
  along a route, and a map opens whole unless coming closer shows much more.
- Kit: the map editor is new, the same on a phone and on a Mac: it fills the screen, has six
  tools (Select, Station or Point, Line, Area, Object, More), and shows only the fields that fit
  what is selected. Stations are joined as they are placed, a line or station is tapped to join or
  split, several things are moved at once, and every gesture has a button and a key.
- Kit: in the map editor, Line on open water starts with "Depth contour" and asks its depth after
  Finish. The keyboard opens after placing a thing until one of that kind is left empty, kept apart
  for stations, objects, contours and areas. "Find" beside the object signs searches them by name,
  Dutch too. More prints the map, saves it as a picture and links to its page.
- Kit: the fields of the drawing editors keep their own look inside the admin, where its form
  styles used to hide their labels, and their styles no longer reach the rest of the page.
- Kit: `UnderlayOption`, `FrameMessage` and `UnfinishedShape` are exported.
- Kit: the package builds again; a test helper of the map editor stopped `svelte-package`.
- The overlay of a dive stands on its own: `map_annotation` may hold its shape in `parts`, with
  kinds of legs, marks and the locator map (`docs/FORMAT.md`). When the map changes, the overlay
  follows it where it surely can and keeps its own shape elsewhere; no dive is rewritten.
- Server: earlier versions of a drawn map from the log's git history, what saving a map does to its
  dives, the dives on a map, and saving only the overlay of a dive.
- A station that is taken off a map leaves its id in `retired_nodes`, and no other station gets it.
  The answer of the admin routes has `retired_nodes` and `renamed_nodes`. Saving a note on an older
  overlay leaves its route alone, and a leg that is not on the map any more stays in the dive.
- An overlay on the locator map belongs to its site: saving the dive at another site with it is
  refused. Of an earlier version of a map, visitors get the texts that the map still has.

- A buddy's sign link works for 30 days (`SIGN_INVITE_DAYS`, was 7), still for one signature. The
  sign box says which name visitors see. Visitors never get a last name: the choice "full name" of a
  person is gone, and shows the alias or first name in files that have it.
- A buddy's page shows visitors the name and the dives; the bio, numbers, map, places, trips and
  years are for the signed-in owner.
- Server: the image runs on Python 3.14; 3.13 still works. Dependencies are upgraded, and `uv lock`
  leaves out versions that are less than a day old, as pnpm 12 does.
- Server: private and draft dives no longer count in anything a visitor sees: the statistics,
  the home-page summary and timeline and the gear dive counts. The owner's statistics and gear
  counts still include private dives.
- Server: a device stays signed in until it has not been used for 90 days (`SESSION_DAYS`, was 30),
  and for a year after signing in at the latest (`SESSION_MAX_DAYS`, new). Devices that are signed
  in now get the same end; one that signed in more than a year ago has to sign in again. A
  `SESSION_DAYS` in your own environment still counts, and both have to be 1 to 3650.
- "Sign out everywhere" in the editor signs out all devices, this one too, and ends the sign-in links
  that were not used yet (`POST /api/v1/auth/logout-everywhere`). It asks first, and says so when it
  fails.
- Kit: the hook passes a renewed session cookie on to the browser. Before, it was often lost, and a
  browser could be signed out although it was used.
- Kit: photo fields ask for JPEG, PNG or WebP, so an iPhone sends a JPEG instead of a HEIC.
- Server: a map seed from OpenStreetMap ends after 30 seconds at the latest and refuses a reply
  over 16 MB or 250,000 points with a request for a smaller radius. Turning the reply into a map
  takes bounded time.
- Server: `divelog tiles` moves new archives into `tiles/` only when all are cut, and removes its
  own archives that no longer belong, also those of an interrupted run; with `--upload` from the
  S3 bucket too, after the new `index.json` is up. `--dry-run` lists them. It changes nothing
  when the log does not load cleanly or places no site, and needs `--remove-many` to remove more
  than half of the archives. A site whose id is not a plain name gets no archive.
- A new commons installs the validator from this repository at the release tag of the server,
  never by a package name alone. Its CI may only read, keeps no token and names each action by
  commit. A commons made earlier needs the same change by hand.
- The install lines in the README and in `docs/KIT.md` name this repository at a release tag.
- The image is published by a job of its own that runs on `server-v*` tags only, and every
  workflow action is named by commit.
- `divelog maps changed` lists only regular files whose name is a map id, `maps render` reads
  nothing outside the checkout and names the place of an error without the file's content.
- The command line prints text of a commons with control characters as visible escapes.
- The capture time and the file name of a photo are for the owner; visitors get `taken_at: null`
  and an empty `original_name`, and `split` and `propose` leave both out of a commons. Files that
  are not photos keep their name.

- Server: what only the owner may see stays out of visitors' answers. Drawn maps carry no tracing
  underlay, and no origin for a `region_only` site; such a site gives no `geo_source`; reference
  maps, also as `default_map`, the gas note and the site and area names as logged are the owner's
  alone, in the search text too. The mail that asks a buddy to sign still names the place as logged.
- Kit: slugs and ids are encoded in one place for every API path and page link; `createUrls`
  takes them raw, so a host must no longer encode them itself.
- Kit: videos, exports and other files that are not photos start private in the upload forms.
- Kit: in the dive editor the guide sits under Story and the computer records under Gas &
  kit, as visitors see both. "Dive facts" leaves out hidden people and uses aliases.
- Kit: an admin page whose session ends while it loads goes to the sign-in page instead of a bare
  401.
- Kit: a source of a site is a link only when it is a web address, and the download link of an
  import file saves the file.
- Kit: odd or oversized site maps, file names and commons names no longer break a page, the sites
  list or a card. Search looks at the first 100 characters.
- Kit: the map editor says when a map has points too far out to show and that saving removes them,
  and does not apply JSON that has them.
- Kit: Open Graph cards are drawn once and only a few at a time (503 above that), and region
  panels are kept.
- Server imports: an import writes over no profile file and no person that is there, and an
  attached profile is added to the dive as it is at that moment. A new dive site from a
  Subsurface file keeps the file's notes as owner-only notes. Computer serials must be letters and
  digits, impossible numbers are left out, and very large or unusual files are refused (XML with
  a document type declaration, a dive of more than 500,000 samples, a log over 4 MB). The Cloud preview keeps no samples, so a
  long dive history stays importable.
- Server: a new dive takes its number as it is written, so two requests cannot write one number;
  a drawn profile no longer replaces the file of a renumbered dive. A Shearwater import reads all
  files before it writes, and skips a dive deleted meanwhile instead of stopping. A missing water
  temperature is left out instead of stored as 0 °C.
- Server: a stored file that no record points at, such as the raw file of an import, is served to
  the owner only. It was open to anyone with its address. Map tiles stay public.
- Server: commits made in another checkout count as soon as a push or a pull brings them in. The
  changed files are read before anything else is written, so a dive made private there is private
  here at once and no later write brings the old version back. Visitors keep getting answers
  meanwhile. A pull whose commons part fails still reads the log, and the admin bar says why a
  pull or push failed. A load that cannot read any dive keeps those there were.
- Server: a write never goes over a file that could not be read or holds something else: it answers
  409 and names the file, and new dives and maps pass over its number. Of two files with one
  number or id the file named after it counts, and the other is reported. A renumbered dive is
  written to its new file before the old one goes.
- Server: a change or a deletion that waited while commits came in answers 409 when another dive,
  person or site has the number or id by then. After a load that failed, the next write reads the
  log again first, and is refused when that fails too. Whether a person, site or region is still
  used is checked at the moment it is deleted.
- Server: a rebase or merge that was cut off when the server stopped is undone at the next start,
  and a pull is finished, of the log and of the commons. Commits made on top of a rebase go back
  on the branch, and every file as it was, also changed by hand, stays under
  `refs/divelog/saved`. A lock file that cannot be removed is reported and does not stop the
  start. Writes no longer wait while a pull fetches.
- Kit: when the server refuses a new site or dive for another reason than a taken id or number,
  the form shows that reason.
- Server: every change of a dive, site, person, trip, region, map, gear item or attachment is made
  to the record as it is at that moment, so an upload or a form no longer undoes a change saved
  while it was busy. Publishing several drafts skips one that was deleted or changed meanwhile.
- Server: a sign link stays with its dive when the log is numbered anew or a start time is
  corrected in git, and follows a new number, date or time from the editor. A link mailed to a buddy ends when their address changes
  or goes; one you passed on yourself stays. Links that are out keep working after the update.
- Server: a buddy note is found by slug first and then by id, and a new person gets no slug that
  is somebody else's id.
- Server: git over SSH accepts only the keys in `GIT_SSH_KNOWN_HOSTS` (new) or else in
  `/etc/ssh/ssh_known_hosts` when that has any; without either the first key is kept in
  `STATE_DIR`. See `docs/DEPLOY.md`.
- An uploaded map starts private, in the kit and in the API, because it is often someone else's
  work uploaded to trace over. The map editor warns when the picture under a map is public.
- A sign link that no longer works, on a dive a visitor cannot see, answers 410 with "This sign
  link has expired" instead of 404. The answer is the same when there is no such dive.
- A mailed sign link keeps working after the dive got another number: it leads to the new one.
- On a phone with the keyboard open the buttons of a search list no longer cover the matches of
  what was typed.
- Server: the owner gets a mail when a buddy signs a dive, `POST
  /admin/dives/{number}/sign-requests/{person}/link` gives a buddy's sign link to pass on by
  hand, and the rows of `/admin/dives/page` count the signatures. The mail to a buddy says what
  signing is.
- Saving a person's page no longer empties the person's bio, which has no field on that page.
- Buddy notes in the dive editor: "Ask" per buddy, a new link for everyone who has not signed,
  "Copy link" to send a link yourself, and a missing e-mail address typed on the spot. The
  heading and the dives list tell how many buddies signed.
- "E-mail buddies to sign" is remembered for new dives only; on an existing dive it starts off, so
  correcting an old dive mails nobody.
- The sign box leads to the map of the dive, and the map leads back to the box.
- Server: a request body has a limit that is checked while it arrives: 256 KB for everyone, 4 MB
  for the signed-in editor, `MAX_UPLOAD_BYTES` plus 1 MB for a whole upload or import request. An
  admin write without a session is answered 401 with its body unread.
- Server: an admin write or a sign-out sent by a page of another origin, also of another hostname
  of the same domain, answers 403. Scripts without `Origin` and `Sec-Fetch-Site` keep working.
- Server: the sign-in request answers at once, the same for any address; a mail that fails is only
  in the log. Everyone together gets ten sign-in mails at once, then one per two minutes.
- Server: rate limits count an IPv6 /64 as one visitor and forget visitors after the window.
  Behind a local proxy that no setting names they go by the address it forwards, with a warning.
- Server: changing `OWNER_EMAIL` ends the sessions and sign-in links of the address before.
- The sitemap lists what a visitor sees, also when the signed-in owner asks for it.
- Reference app: its pages cannot be framed, and the server gets the visitor's address from the
  app, not from the visitor's own `X-Forwarded-For`. Behind a TLS proxy set
  `ADDRESS_HEADER=X-Forwarded-For` and `XFF_DEPTH=1` (docs/DEPLOY.md).
- Server: a commons is read with care, because others write in it. Symbolic links, YAML aliases, ids that are not a plain name, impossible positions and photos outside the
  commons are reported to the owner and skipped, and so is what goes over a limit of size and
  number that is far above a real commons. A broken `divelog.yaml` or gear file no
  longer stops the start. Drawn maps from a commons show only on sites of that commons.
- Server: `/media/repo` and `/media/commons` serve photos, and sketches from `maps/seed`, but no
  other file types.
- Images in texts show only when they are files under `/media/`.
- Your own photo stays when a commons photo has the same id. Deleting a personal site also deletes
  its drawn maps, and a map whose site is gone is reported. A map with the route of a dive on it,
  and a site with such a map, are not deleted (409 with the dive numbers).
- Points and lengths on a site map are at most 1,000,000 metres.
- A personal site that is not a fork shows no maps of a commons site with the same id.
- `divelog sites propose` and `split` round the position of a `region_only` site and leave out its
  access point, `geo_source` and sketches, and stop when a text still has the position. `split` and
  `adopt` keep what was left out in the private notes. Shared photos have no metadata. `propose`
  refuses a commons checkout with symbolic links and takes photos only from the log and the media
  store.
- `divelog sites adopt` removes a map or photo from the log only when the commons has the same one,
  notes and title included,
  and `--all` leaves out a site whose facts the commons changed.
- `divelog sites split` writes `IMPORT-REPORT.md` into the log instead of the new commons.
- `divelog validate --kind sites` also reports symbolic links, other file types and images from
  elsewhere.
- Server: nothing in a stored file can run in the browser. Images, videos and PDFs open as before;
  any other file under `/media`, and among the reference maps, is a download.
- Server: the photos of a private or draft dive are served to the owner only, and to a buddy
  through the page of a sign link for as long as it works. The avatar of a hidden person is the
  owner's too, and so is a file under `media/` in the log repository that no public record names
  or that `media/manifest.json` marks `"public": false`.
- Server: the tile index and the tiles leave out an area with a site that became `region_only`
  after they were built, until `divelog tiles` has run again.
- Server: with an S3 bucket, files and byte ranges are passed on in small parts, not read whole.
- Server: photos are processed one at a time by libvips, a few rows at a time, and take a fraction
  of the memory: a 12-megapixel photo of a phone fits beside the server in a container of 256 MB.
  One that would take more than `PHOTO_MEMORY_MB` (new, 62 by default) or than the container has
  left is stored a little smaller, or refused with the advice to save it as JPEG or make it
  smaller; docs/DEPLOY.md says what fits. The stored JPEG is no longer progressive and about a
  tenth larger, the smaller sizes about a twentieth. A grey PNG of 16 bits keeps its shades. The
  comment in a JPEG is removed with the other metadata. New dependencies: `pyvips` and
  `pyvips-binary`, which has libvips (LGPL) in it, and `cffi`.
- Server: uploads and photos in progress are kept in `STATE_DIR/tmp`, not in `/tmp`, which may be in
  memory. A photo that the server has no memory for at that moment gets a message of its own (503),
  and a full disk is named as such (507); a photo is stored whole or not at all.
- Server: a photo is refused when its file has more than 8 MB beside the picture, and a colour
  profile over 1 MB is not kept. A photo of one pixel high is read. An upload goes before the
  photos of the commons that visitors wait for, and one of those without room in memory is tried
  again after a minute.
- Server: an upload may be 20 MB (`MAX_UPLOAD_BYTES`, was 50 MB). The answer to a larger one names
  the limit, for attachments and all imports, and arrives also while the browser is still sending.
  At most two uploads are received at a time, and one of which nothing arrives for 30 seconds ends
  with a 408 and makes room for the next.
- Kit: a file that is too large is named as such also when a proxy refuses it without a message.
- `divelog media upload` names a photo it cannot process, goes on with the others and ends with
  exit code 1.
- Server: a new avatar or gear photo that is refused leaves the old one in place and no file
  behind, and files are deleted only after the record without them is saved. The sign links of a
  deleted dive end also when its files cannot be deleted.
- Server: a commons photo that was replaced no longer shows in its old sizes, one that failed
  on a full disk is tried again at the next request, and a commons record
  cannot change who sees a file of the log or have it deleted.

## 0.8.0 — SvelteKit 3 (27 December 2026)

Breaking for hosts of `@divelog/kit`; the API major and data format stay at 1.

- `@divelog/kit` needs SvelteKit 3 (`^3.0.0`), Svelte `^5.57.1` and, for the maps,
  `maplibre-gl` `^6.23.1`. SvelteKit 2 is no longer supported.
- Packaged with `@sveltejs/package` 4: files moved to `dist/src` and declarations to
  `dist/types`. The export names are unchanged; the top-level `svelte` field is gone.
- Building the kit and the reference app needs Node 26.9 or newer. The reference image is
  `node:26.15.1-slim`.
- Tabs and list filters update the address with shallow `goto`, so a host's `beforeNavigate`,
  `onNavigate` and `afterNavigate` now see them; skip those with `shallow` (docs/KIT.md).
  The kit's own unsaved-changes guards and back link ignore them.
- The nearby list's button is now named "Use this site: <name>" (was "Use <name> instead"),
  so its accessible name contains its visible label.
- Leaving an editor with unsaved changes through a link that is not a page of the app now
  follows the link after "Leave".
- SvelteKit 3 also refuses cross-site `POST`, `PUT`, `PATCH` and `DELETE` requests without a
  `Content-Type`; a plain-HTTP deployment of the reference app must set `ORIGIN`.
- Svelte syntax deprecated in 5.62 (`use:`, `class:`, `{@const}`) is replaced; animejs 5.
- Server: all Python dependencies upgraded (FastAPI 0.169, Starlette 1.11, Uvicorn 0.58,
  Pillow 13, rapidfuzz 4, boto3 1.45). API and data shapes are unchanged, apart from
  `format: binary` on the upload fields in the OpenAPI document. The server image moves to the
  current `python:3.13-slim` digest, and S3 requests use botocore's `standard` retry mode by
  default (3 attempts).

## 0.7.2 — select chevrons (16 December 2026)

- The select chevron from 0.7.1 was hidden on selects whose component sets `background`
  (`.toolbar select` on Sites and People, the globe's size and colour options): the rule is now
  three attribute tests strong, so it wins there too. Add `data-native` to a select to keep the
  browser's own look.

## 0.7.1 — the log page lines up (16 December 2026)

Kit only; the server is unchanged apart from its version.

- Log: chart cards in a row share one height, bars fill the card and links and captions sit at
  the bottom; the year chart labels every second year when the card is narrow.
- Log: the records (deepest, longest, coldest) and "diving since" sit on the stats cartouche's
  four columns, two by two on a phone.
- Globe: it stands on a darker abyss (`--dl-color-abyss`, falling back to the page colour mixed
  with black), so the sphere's edge reads; the controls under it start at the frame edge, with a
  rule between "Pause rotation" / "Whole world" and the country chips; map control glyphs are
  white.
- Dive list: the date, depth, time and water columns have fixed widths, so they line up down the
  list; "Show more" and "Show all" are one solid and ghost pair.
- Selects draw their own chevron (`appearance: none`): WebKit ignored their `min-height` and drew
  them 25 px tall on an iPhone; they are now as tall as the inputs and buttons beside them.

## 0.7.0 — Sea chart look (16 December 2026)

A new look for the log and the admin, made with dennisbakhuis.nl's "Sea chart" redesign: a
lighter mid-water palette with stepped surfaces, chart blue for anything you can press, magenta
(`accent2`) only for "you are here", Archivo headings and italic soundings, 2 px chart blocks
instead of pills and caps labels. The API and data format stay at 1; nothing changes on the
server.

Theming (see docs/KIT.md):

- New tokens: `--dl-color-accent2`, `-accent2-ink`, `-accent2-soft`, `--dl-color-border-control`,
  `--dl-color-code-bg` / `-code-text`, a named type scale (`--dl-text-micro`, `-label`, `-small`,
  `-body`, `-lede`, `-h3`, `-h2`, `-h1`, `-display`), width axes (`--dl-display-wdth` …),
  rule widths (`--dl-rule-*`) and `--dl-measure`. Defaults are the depth palette; each falls back
  to the host's `--color-*`. **A light host must set the accent2, border-control and code tokens**
  (the reference app shows both modes).
- **Breaking:** `--dl-text-xs` … `-3xl` are deprecated aliases onto the named scale (removed in
  1.0), so their sizes changed. `--dl-color-warm` / `-warm-soft` are aliases of accent2 and no
  longer read the host's `--color-warm`. `.dl-kicker` is gone.
- **Breaking:** `notableTiles` is removed from `@divelog/kit/core`; `headlineTiles` returns the
  four headline tiles StatsBand shows. Depth and year colours come from `DEPTH_RAMP` /
  `YEAR_RAMP` (`rampColour`, `rampGradient`), shared by the dots and the map key.

Pages:

- Log: a ruled stats cartouche (dives, time underwater, countries, sites) with three records; no
  count-up on "diving since"; charts in chart blue with the selection in magenta and the current
  year marked; "scooter" for the `dpv` tag in charts, filters and the table; a "Dive words"
  glossary at the bottom, linked from the intro and from the tags.
- Sites: cards show the site's drawn map (a light, quantised outline in `SiteRow.map`, about
  80 KB for 203 sites), country jump links with counts, compact row cards on phones.
- Trips: one timeline row per trip under a year rule.
- Dive, site, trip, region, person and gear pages: facts in a ruled cartouche, a meta line
  instead of caps kickers, tap-to-open definitions for jargon (`Term`, `Jargon`, `Glossary`),
  revision and licence moved to "Sources and history", "not in the log yet" instead of "0 dives",
  route key colours that match the map, a faster people cascade.
- Drawn maps: labels never overlap (priority by kind), avoid the controls, compass, scale bar,
  frame edges and the dive route, depths under names appear from 1.4× zoom, text stays ≥12 px,
  the opening view fits the dive zone, colours from the tokens, SVG controls. The MapLibre maps
  draw a chart-palette basemap; the globe lost its glow and halos.
- Admin: depth palette, 44 px controls and touch targets on phones, stacked tables at 390 px,
  safe-area insets on save bars, 16 px inputs so iOS does not zoom, SVG icons for the old glyphs.
- OG cards use Archivo (the Space Grotesk and JetBrains Mono files are gone).
- No page scrolls sideways on a phone (visually hidden tables, the year strip, region grids and
  long links were the causes).

## 0.6.3 — dives list in Safari (23 October 2026)

- On the admin dives list in Safari, the status filters, the search and the other controls
  opened the last dive on the page. Rows stay clickable without the overlay that caused it: a
  click anywhere on a row that is not a link or control opens the dive, with Cmd, Ctrl, Shift
  or the middle button in a new tab, and selecting text in a row does not open it.

## 0.6.2 — import page on the phone (22 October 2026)

- While a split, join or clock offset is being worked out, the Shearwater Cloud preview is
  marked busy, leaves out the planned draft numbers until the server answers and says "Working
  out the parts…" where a newly split dive's parts will appear, so no half-updated preview shows.
- Previous imports read as cards on a phone, with the file name in full; the table stays from
  480 px up.
- The import page's introduction starts from the Shearwater Cloud export.
- A joined Cloud dive stores each computer dive's raw log under its own number
  (`<id>-<serial>-902.swlog`, `-903.swlog`); `-1`, `-2` stay for logs that share a number.

## 0.6.1 — dives recognised by computer and date (22 October 2026)

- A computer dive number only matches a logged dive dated within a day of the computer dive, so
  a new computer whose numbers restart at 1 no longer attaches its #14 to a hand-logged dive
  `computer: [14]` from years ago. A number on a far date falls through to the time match. This
  holds for the Shearwater Cloud and XML imports.
- Profiles from the Shearwater Cloud import keep the Cloud `DiveId` of each log in
  `"source_ids"`, after `"source"`; joined and split dives carry the ids of their logs. A dive
  whose id is in a profile is recognised as already in the log, even after its computer number
  was removed from the dive, and cannot be linked, joined or split again.

## 0.6.0 — Shearwater dives from the phone (22 October 2026)

Dives come into the log from a Shearwater computer without the desktop app: the database the
Shearwater Cloud app exports (Profile tab → Export (\*.db)) is uploaded on the import page, and
the server reads the computer's own dive records from it. The API changes are additive
(`POST /admin/import/shearwater-cloud`, `ImportResult.dives`); data format stays 1.

- The import page opens with a Shearwater Cloud card. It takes the app's `.db` export, the
  desktop `dive_data.db` or an account ZIP, and previews every dive in it: a new draft, a
  profile for a logged dive, already in the log, or unreadable. Only dives newer than the log's
  latest imported one start ticked, so the whole export can be uploaded every time. "Import
  from Shearwater" on the Dives and New dive pages goes straight to it.
- A dive is matched by its computer number and serial, else by the nearest logged dive that day
  within 10 minutes, never one that already has a profile from that computer. A clock offset
  corrects a drifting computer clock and flags the dive ("time corrected by +7 h (was 07:44)").
- Each new dive can belong to a logged dive of the same day ("Belongs to"), with the clearly
  nearest one suggested. Adding a profile to a logged dive only fills its empty time in, time
  out, average depth and water temperature.
- Dives the computer ended at a surface break can be joined ("Same dive as #13 (surfaced 12
  min)") into one dive with one profile, and a dive it kept going through a surface break can be
  split at the break into one dive per part, each with its own profile and "Belongs to". A
  break where a logged dive starts is suggested; neither happens on its own.
- Shearwater PNF dive logs are parsed by a parser written from `docs/SHEARWATER.md`, with the
  format knowledge credited to libdivecomputer and Subsurface in `NOTICE`: samples on the
  computer's real interval from t = 0, the surface tail after the dive trimmed, logs split in
  two by the computer merged. `divelog import shearwater-pnf` uses it and writes full profiles,
  with the stop depth from the right field.
- The raw log of each imported dive is kept under `imports/YYYY/MM/`, and the import is listed
  with format `shearwater-cloud`. The Shearwater XML import shares the matching, so it no longer
  attaches a profile by time to a dive that already has one.

## 0.5.0 — logging from a phone, buddies sign by e-mail, patched trust stores (21 October 2026)

Every admin function has to work on a phone; this release makes logging a dive at a new or
known site, with photos and the route swum, hold up on one, lets buddies sign a dive through a
mailed link, and rebuilds the images on trust stores that refuse the compromised eMudhra
intermediates. Data shapes stay compatible and the API changes are additive; the server adds
`POST /auth/verify`, the sign endpoints, `pillow-heif`, and stricter validation.

- The combobox footers ("+ New site", "From the commons", "Add person", "+ New trip") and the
  ▾ toggle respond to a tap on iOS Safari, which blurred the input before the click landed. The
  list fits above the on-screen keyboard with its footer always visible, inputs are 16 px on
  touch screens so iOS no longer zooms, Enter closes the keyboard instead of saving, and every
  button, option, chip and nav link is 44 px on a coarse pointer.
- The new-site and new-trip dialogs are kit dialogs: the page behind them no longer scrolls,
  and a dialog starts with the type and water of the site in the form. A country or region
  suggested from the previous site is only a suggestion: the pin replaces it, with the "from
  the pin" and "nearest" chips, and a region of another country is dropped when the country
  changes. A pin at sea clears a country the pin had set.
- Pasted positions keep each coordinate's own hemisphere ("N20°30.000' W087°18.000'" is now
  west), read unmarked degrees-minutes-seconds, refuse leftovers instead of guessing, and take
  a Google Maps link's dropped pin. "Use my location" asks for a fresh fix and says when it is
  rough. The pin drags without scrolling the page, a paste keeps its zoom, the map stays near
  the previous site instead of framing the whole country (and a country frames its largest
  polygon only), and create waits for the pin's country lookup.
- The route editor opens full screen on a phone ("Draw on the map"), with the tools in a bottom
  strip. Taps on stations survive a finger wobble, slow drags pan, iOS pinch no longer zooms
  twice, a public map takes over gestures only after a tap, the first track point is drawn,
  pins and turns can land on stations and lines, notes are kept as typed, every step including
  Clear is undoable, hints say "Tap" on a touch screen, and a free-drawn track no longer dims
  the whole map. The site page's "All dived lines" draws free tracks too. An empty annotation
  is saved as none.
- The dive form: Save & new starts a blank form every time (the second one used to keep the
  dive just saved and fail with "already exists"); a published dive opens unchanged instead of
  being auto-filled; a derived water temperature, interval or trip clears when its source goes
  away and a restored backup keeps what was typed; picking another site drops the old site's
  route and section; the surface interval takes a full keyboard and reads 1.15 as 1:15; a time
  out before the time in is an error instead of a 24-hour dive; filled tank rows need a
  cylinder; field errors without a control show in the save bar; edits typed while photos
  upload survive; the backup is written when the page is hidden; photos offer the camera.
- Toasts sit under the admin bar on a phone instead of over the save bar, at most three at a
  time; the Menu's repository and commons panels open inside the Menu.
- Buddies sign a dive by e-mail. Tick "E-mail buddies to sign" next to Save and every buddy
  with an e-mail address in their person record gets a mail with a link to the dive page
  (`/dive/{n}?sign=…`), valid for 7 days. The page shows the dive, also a private one, with a
  sign box: a short comment, a finger-drawn signature or doodle, and a choice whether the note
  is shown on the dive page. Submitting stores the note on the dive and spends the link; the
  page then says "You signed this dive on …". A buddy is mailed once per dive, saving again
  mails only buddies never asked, there are no reminders, and only the editor's Resend sends a
  new link. The editor shows per buddy whether a request is open, expired or signed, sets a
  note public or private, deletes it or withdraws a request. The public dive page lists the
  notes under the buddies. Format: `buddy_notes` on a dive (person, comment, strokes in a
  1000 × 400 box, signed_at, public); server: `POST /admin/dives/{n}/sign-requests`,
  `DELETE …/sign-requests/{person}`, `DELETE …/buddy-notes/{person}`, public
  `GET|POST /dive/sign/{token}`, settings `SIGN_INVITE_DAYS` and `SIGN_MAIL_SUBJECT`, invites
  in the auth state file. A form save sets `public` on the notes it names and never deletes.
- A magic link works for two minutes (`MAGIC_LINK_MINUTES`, still an env setting) and the
  login page says so from the request's `valid_minutes`.
- Server: a save during a photo upload no longer undoes the other (uploads change the stored
  dive under the lock); a commit made during a running push is pushed; writes, commits and
  rebases share one repository lock and a failed `add` is an error; the mailed link signs in
  only when a browser opens it as a page, so link scanners cannot spend it; a sliding session
  issues its cookie again; HEIC photos decode; photos are recognised by their bytes, keep their
  colour profile, are processed off the event loop and are dated by DateTimeOriginal; files
  that are not processed default to private. A dive's annotation follows renamed map nodes,
  moves to the map's revision only when nothing was dropped, and must be on a map of the
  dive's site. Site create checks the country, region and id prefix, claims the id under the
  lock, and a 409 says whether the log or the commons has it. Trip saves keep the override's
  merge list and cover, and a trip slug is validated.
- Images: the server and reference images pin their base by digest with the October 2026
  trust stores (Debian `ca-certificates` 20250419+deb13u1, Node 22.23.4, certifi 2026.10.19),
  and boto3 verifies against the OS store, refusing chains forged from the compromised eMudhra
  intermediates.

## 0.4.2 — the CLI finds the commons inside the container (18 October 2026)

- `divelog validate`, `sites status|adopt`, `commons pull`, `tiles` and `sitemap-osm fetch` find
  the commons like the server: `--commons`, else `COMMONS_ROOT`, else the `divelog.yaml` source
  path. In the image they no longer report every overlay as lacking a commons record because
  `divelog.yaml` names a path on the operator's machine; a commons path that does not exist is
  an error naming it and the three ways to set it.

## 0.4.1 — git identity in containers (18 October 2026)

- The server sets the owner as git author *and* committer for every commit, pull and rebase.
  A container has no `user.name` or `user.email`, and git refused to commit without one, so
  admin edits were written to disk but never committed or pushed.

## 0.4.0 — commons search, near me, optional atlas (18 October 2026)

Finding a site in the commons is forgiving and location-aware, and an instance can list the
commons sites you have not dived yet; every server change is additive.

- Searching the commons from the admin takes several words, each matching a name, alias or
  area ("blue hole dahab"), and forgives small typos ("tortuge" finds Tortuga); exact and
  prefix matches rank first. The new-site "already known?" check uses the same search for names
  and aliases. The server now depends on `rapidfuzz`.
- The commons search has a "Near me" button where no site position is given: it uses the device
  location to list commons sites within 25 km. Hits found around a point show how far away
  they are ("400 m away", "13 km away").
- `PUBLIC_COMMONS_SITES` (off by default, optionally limited by `PUBLIC_COMMONS_REGIONS`) lists
  commons sites you never dived in the public site list, region pages and region maps; the kit
  marks them "not dived" (badge, hollow marker) and the sites list gets an "Only my dives"
  toggle. Region site lists carry a `dives` count, and an undived `MapSite` has 0 dives and
  null years.
- The server logs a warning at startup while `SESSION_SECRET` is the shipped default, and
  refuses to start on it when `COOKIE_SECURE` is true.

## 0.3.0 — the UX rework (10 October 2026)

Logging a dive and creating a site now take far fewer clicks and less typing, every admin page
works on a phone, and the whole interface is usable from the keyboard and with a screen reader.
Public page addresses, data shapes and SEO are unchanged; every server change is additive.

### Bugs and safe defaults (U0)

- Saving a dive no longer wipes the cover photo that was set after the page opened.
- A new dive without tanks is no longer saved as nitrox 32 behind your back; it has no gas.
- No more made-up duration and depth (45 min, 18 m): the fields start empty and must be filled.
- The date of a new dive is today where you are, not in UTC.
- The admin menu marks the section you are in, not always "Dives".
- Enter in a search box picks the first hit instead of saving the whole dive.
- Imported sites always get a country prefix in their id, and hand-typed site ids are checked
  (and checked for being free) while you type.
- Photo actions (cover, caption, delete, move) report failures instead of failing silently;
  moving a photo is one request.
- The login page shows the "Mailpit" hint only in development.

### Building blocks (U1)

- New kit components with full keyboard and screen-reader support: `Dialog`,
  `ConfirmDialog`/`confirmDialog()`, `Popover`, `Tabs`, `Combobox`, `Field`, `Disclosure`,
  `Toolbar`, `SkipLink`, `LiveRegion`/`announce()`. Browser `confirm()` boxes are gone.
- Type and spacing scales, one input style, a visible focus ring from the kit itself, readable
  faint text (`#8a9bb3`) and control borders with enough contrast, reduced-motion rules.
- Toasts stay mounted, pause on hover, keep errors until dismissed, and are announced.
- Server errors on a field (422) land on that field.

### Server endpoints (US)

- `GET /admin/dives/template`, `GET /admin/dives/page`, `POST /admin/dives/publish`,
  `POST /admin/preview/markdown`, `GET /admin/sites/nearby`, `POST /admin/sites/{id}/maps/seed`,
  `GET /admin/meta/site-fields`, `GET /meta/countries`, `GET /meta/licences`, and a dry run for
  imports. Gear setups can carry tanks, suit and weights; photos a licence, author and source;
  site saves a "what changed" note. Latitude and longitude are range-checked.

### Logging a dive (U2)

- "+ New dive" on every public page for the owner, and "Log a dive here / with X / on this
  trip" on site, person and trip pages, each prefilling the form.
- The new-dive page loads one template: the previous dive, the last dive at the site and the
  sites and buddies you use most.
- The form opens with the essentials; everything else is in sections that remember whether they
  are open. Site, buddies and trip are searchable pickers with your recent choices first.
- Duration from time in and out, surface interval from the previous dive, water temperature
  from the last dive at the site and the trip from the date are filled in for you (and marked
  so). "Same as previous dive" fills the blanks in one go.
- Save, Save & new, Save & next draft, Ctrl/⌘-S, a save bar that stays in view, field errors
  that take you to the field, a guard against leaving with unsaved changes and a backup that
  survives a reload. Photos chosen before the first save are uploaded right after it.
- The dive list pages through the server, keeps its search, filter and sort in the address,
  sorts by column and publishes drafts together. Imports show a dry run first.

### Creating and editing a site (U3)

- One "new site" form for the page and the dive editor: type the name, tap the map. Country,
  region and id follow from the pin; sites that look the same, in your log or the commons, show
  up as you go. Create, create and log a dive, or create and draw a map.
- The site editor is one page with tabs: Details, Location, Maps, Photos, Dives. Commons fields
  are locked with one "Fork to edit" button; your own fields are marked.
- Photos can carry a proper licence, author and source.

### Map editor (U4)

- "Start from OpenStreetMap" draws a starter map around the site; blank site and stick maps
  start at the site's position. Nothing is stored until "Save map" (one commit).
- Trace over the locator map without any aligning; drag and two-point scaling for other
  underlays.
- Single-key shortcuts only work while the drawing has focus, are listed under "?", and can be
  switched off. Pinch zoom, a bottom tool strip and a details sheet on phones.

### Public pages and the shell (U5)

- Skip link, labelled navigation, named pager links, real links inside dive rows (site, trip,
  buddy), a back link that keeps your filters, the sites filter in the address.
- The world map's dots are links or buttons you can reach with the keyboard; the globe has a
  "Sites in view" list, a pause button and a popup that takes and returns focus.
- Larger tags and nav pills, a temperature legend on site pages, underlined region links.
- The admin bar folds into a menu on narrow screens.

### Tests, polish and release (U6)

- An existing dive's template now finds an earlier dive on the same day (`before=` on
  `GET /admin/dives/template`); the site workspace's Dives tab asks the server for the site's
  dives (`site=` on `GET /admin/dives/page`); site photos can be reordered
  (`PUT /admin/sites/{id}/attachments/order`, log and forked sites); `GET /meta/countries`
  lists every ISO 3166 country.
- "Create & draw a map" opens a blank map straight away; a blank map nobody drew on is not
  "unsaved work".
- `toLatLon` turns drawing points the same way as survey shots and the locator underlay, and
  the CLI map render draws its north arrow the same way as the site pages.
- The map editor's press-and-hold menu works with the arrow keys; the dive route tools are a
  `Toolbar`; the person, trip and region forms use `Field` with errors on their fields; the
  site and region tables no longer push a phone page sideways; the home tile's counters are
  read once.
- The reference app's end-to-end tests run axe on every public and admin page signed in and
  out at 1280 and 390 px, the keyboard flows (a repeat dive in six actions, a site with a map
  in five) and a phone pass of every admin page and both editors.
