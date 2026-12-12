# CLAUDE.md for clipper

clipper cuts basketball footage into tagged clips. It is a SvelteKit app that runs on the user's
Mac and is opened in Chrome. Nothing is hosted: no Vercel, no auth, no deploy. Product docs
(brief, plans, decisions) live in isengard under `apps/clipper/`. Write no plans here.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Dev server on `http://127.0.0.1:5173`. Opens the library, migrates, starts the job queue. |
| `npm run build && npm start` | Production server (adapter-node) on the same address. Run it from the repo root, where it finds `drizzle/`. |
| `npm test` | Vitest on the pure functions in `src/lib/`. |
| `npm run check` | `svelte-check` types. |
| `npm run db:generate` | `drizzle-kit generate` after a schema change. The server runs new migrations at startup. |
| `scripts/make-test-footage.sh` | Writes the barcode test footage into the library's `raw/`. See Test footage. |
| `node scripts/verify-scrub.mjs <editor url> [--barcode]` | Measures the scrubber in Chrome. See Verify a change. |

Install with `npm ci`. To add a package, run `npx npm@11.21.1 install <pkg>` (npm 11.4 crashes).
ffmpeg and ffprobe come from `PATH`, or from the `FFMPEG` and `FFPROBE` variables.

## Library and footage

The library is the one folder clipper writes to. Footage is what clipper reads, and it can live
anywhere on the Mac.

At startup the server opens `CLIPPER_LIBRARY` if it is set, then the `library` path in
`~/Library/Application Support/clipper/settings.json`, then `~/Clipper` (`startingLibrary` in
`src/lib/settings.ts`). Choosing a library on the Library page writes the settings file. While
`CLIPPER_LIBRARY` is set, the server never reads or writes the settings file, so a test or a
runner can't change the user's choice. `openLibrary` in `src/lib/server/library.ts` creates what
is missing and runs new migrations.

| Path | Owner | Contents |
|---|---|---|
| `raw/` | The user | The library's first footage folder. clipper only reads it. |
| `proxy/<sourceId>.mp4` | clipper | 720p scrubbing proxy |
| `thumbs/<sourceId>.jpg`, `.json` | clipper | Sprite sheet and its index (`SpriteIndex` in `src/lib/ffmpeg.ts`) |
| `clips/<date>-<name>/` | clipper | Exports |
| `clipper.db` | clipper | SQLite, WAL mode |

Never write, move, or delete anything in a footage folder or in a file added on its own.
`proxy/` and `thumbs/` can be deleted. When a source's editor opens and its proxy files are gone,
the source goes back to `pending`. To rebuild a proxy by hand, set its source's `proxy_status` to
`pending`.

## Switching libraries

Choosing a library switches the running server with no restart. `switchLibrary` in
`src/lib/server/switch.ts` does it in this order:

1. `holdJobs` stops new jobs, drops queued exports, and kills a running ffmpeg. A stopped proxy
   goes back to `pending` in the old library.
2. `importSettled` waits for a scan in progress to finish.
3. `openLibrary` opens the new library. If it throws, the old library stays open.
4. `setLibrary` makes the new library current, closes the old database, and saves the settings
   file.
5. `releaseJobs` starts the queue on the new library.

Get the database with `db()` and the library's paths with `library()` where you use them. Never
keep either in a module-level constant. A job or a scan keeps the `Library` it started with and
writes only to it, so nothing writes into a library after it closes.

## Data shape

The schema is `src/lib/server/db/schema.ts`. The enums are in `src/lib/domain.ts`.

| Table | Holds |
|---|---|
| `games` | `date`, `name` (defaults to the date), `gym_id`, `notes` |
| `folders` | A footage folder: `path` (unique), `added_at`. Scans read its top level only. |
| `sources` | One video file, read in place: `path` (unique), `folder_id` (null for a file added on its own), `missing`, `chapter_group` (GoPro clip number, or the file stem), `chapter_index`, probe facts, `recorded_at`, `proxy_status` (`pending`, `running`, `ready`, `failed`), proxy and sprite paths |
| `clips` | `source_id`, `game_id`, `in_s`, `out_s` in seconds within the source, rounded to milliseconds |
| `clip_tags` | `action_id`, `player_id` (null for a tag with no player), `points`, which only tags from before round 2 have (2 or 3). The app never sets it. |
| `actions` | `key` (one letter, unique), `label`, `sort`. Seeded with Score S, Assist A, Block B, Steal T, Rebound R, Turnover V, Move M. The Players page edits them. |
| `players`, `gyms` | `players` has `name` and `hotkey`, a unique digit, and nothing about teams. When teams come back they belong to a game. |
| `exports` | The latest export of each clip: `path`, `mode` (`copy` or `encode`) |

A clip covers frames `[in, out)`. The out frame is the first frame left out, so a clip's frame
count is `out - in`. A clip never crosses a chapter boundary.

A clip's name is computed, never stored. `clipName` in `src/lib/clips.ts` returns "Clip 4" until
the clip has a tag, then "Linh Move 1 + Brian Score 3". Each tag is the player's first name, the
action, and a count of that player's tags of that action in the game, in clip order. A tag with no
player is the action alone. Exports keep the old file names (`exportFileName`).

`parseAction` in `src/lib/actions.ts` refuses a key another action holds and the letters the
editor uses (`RESERVED_KEYS` in `src/lib/domain.ts`: E, I, J, K, L, O). Deleting an action that
tags use is refused with the count.

`sources.missing` is null when clipper can read the file. `gone` means the last scan didn't find
the file. The next scan that finds it clears the flag, so a file on an unplugged drive comes back
by itself. `removed` means the user removed its folder or file from Footage, and only adding that
folder or file again clears it. A missing source keeps its clips and proxy, and the queue skips
it. `reconcile` in `src/lib/footage.ts` holds these rules.

Every scan reads each folder, imports new files, and reconciles the sources it already has. It
runs on each Library page load and on Rescan. The first time a library opens with this schema,
its `raw/` becomes its one folder. `PRAGMA user_version = 1` records that, so removing `raw/`
later sticks.

### Migrations

`migrateSafely` in `src/lib/server/library.ts` runs them when a library opens. drizzle runs every
pending migration in one transaction, where `PRAGMA foreign_keys` does nothing, so it turns foreign
keys off first. With them on, rebuilding `players` cleared the player on every tag of a copy of
Liam's library, and rebuilding `games` would delete its clips. Before migrating an existing library
it copies `clipper.db` to `clipper-before-<when>.db` beside it. It stops if the migration breaks a
reference that wasn't broken before.

Dropping a column that has a foreign key rebuilds its table. drizzle-kit's SQL for that is wrong
here. It adds `NOT NULL` columns with no data and doesn't move data between columns. Write those
migrations by hand, as `drizzle/0002_actions_table.sql` does, and keep the snapshot drizzle-kit
writes. drizzle-kit asks about renames and fails without a terminal, so run `npm run db:generate`
in a terminal. Test a migration on a copy of a real `clipper.db` (with its `-wal` and `-shm`) and
compare every row before and after.

## Code map

Pure functions with tests live in `src/lib/`. Routes and the ffmpeg runner only call them.

| Module | Does |
|---|---|
| `gopro.ts` | GoPro names (`GX010042.MP4` is chapter 1 of clip 0042) and video file filtering |
| `settings.ts` | Parses the settings file and picks the starting library |
| `footage.ts` | `reconcile` decides what a scan changes about the sources clipper has |
| `browse.ts` | What the folder browser lists |
| `games.ts` | Puts a recording into the game whose nearest source is within 3 hours |
| `probe.ts` | Parses ffprobe JSON. Picks the first real video stream, skipping GoPro data streams and cover art. |
| `sources.ts` | Orders a game's chapters, and gives each source's offset on the game clock |
| `timecode.ts` | Frame math and `mm:ss.ff` formatting |
| `marks.ts`, `transport.ts`, `tags.ts` | Reducers for I/O marks, J/K/L shuttle (K and Space toggle play), and the tag flow (`tagInput`) |
| `undo.ts` | The editor's undo history: entries with `undo` and `redo` thunks, capped at 100. A new action drops the redo branch. |
| `clips.ts`, `sprite.ts` | Clip order, timeline lanes, and clip names (`clipName`), sprite tile CSS |
| `actions.ts` | Checks an action's key and name (`parseAction`) |
| `ffmpeg.ts` | Every ffmpeg argument list, and `-progress` parsing |
| `exportName.ts`, `range.ts` | Export paths, HTTP `Range` parsing |
| `scrubber/player.svelte.ts` | The `Player` class that drives the `<video>` |
| `server/jobs.ts`, `server/ffmpeg-runner.ts` | The job queue and the ffmpeg child process |
| `server/library.ts`, `server/switch.ts` | Open the library and hold it, and switch libraries while the server runs |
| `server/importer.ts`, `server/queries.ts` | Footage scans and single-file imports, shared reads |

Routes: `/` is the Library with Footage, `/games/[id]` is the Game page with export,
`/games/[id]/sources/[sid]` is the editor, and `/players` manages players, actions, and gyms. JSON
endpoints are under `/api`. `/api/browse` lists a folder on the Mac for
`src/lib/components/FolderBrowser.svelte`, because a browser can't return a folder's path from
its own picker. `/media/{proxy,thumbs,raw}/<sourceId>` streams files with `Range` support, which
seeking depends on.

## The job queue

`src/lib/server/jobs.ts` runs one ffmpeg at a time inside the server process, at nice 10 so an
encode never slows the editor.

- Proxies are durable. The queue takes the lowest-id source with `proxy_status = 'pending'` that
  isn't missing. When a library opens, its `running` rows go back to `pending`.
- Exports are in memory. They run before pending proxies but wait for a running one. A restart
  drops queued exports. The `exports` table keeps finished ones.
- A proxy job runs two ffmpeg passes. The first writes the proxy. The second reads only the
  proxy's keyframes to build the sprite.
- Outputs go to `.part` files and are renamed when ffmpeg exits 0.
- The encoder order is libx264, then h264_videotoolbox. On an M1 Pro, VideoToolbox was slower
  for these proxies (5.2 against 3.5 seconds per minute of 1080p30 HEVC).

The open library, the queue state, and the running scan are `globalThis` singletons, so Vite's
hot reload never opens a second database or starts a second queue. If you change the shape of any
of them, restart the dev server.

## The editor and frame math

`Player` keeps `frame`, the integer playhead the user moves, and `shown`, the frame on screen
from `requestVideoFrameCallback`. Every input moves `frame` at once. The video follows with at
most one seek in flight, always to the newest target. Seeks go to the middle of a frame
(`seekTime`), so the decoder never lands on a neighbour.

- 1x plays natively, with sound. Shuttle at 2x to 8x, forward or back, seeks every display
  frame. In Chrome that showed 59 to 60 pictures a second, where `playbackRate` showed 30 to 45.
- Stored times are `round3(frame / fps)`. Convert them back with `toFrame` (round). Use
  `frameContaining` (floor) for `video.currentTime`.
- Proxies keep the source frame rate and have a keyframe every 15 frames with no B-frames.

## The timeline: bands and marks

`Timeline.svelte` draws three things, each with its own color token in `src/app.css`.

| Thing | Token | Shape |
|---|---|---|
| Playhead | `--accent` | A 2 px line with a triangle on the ruler |
| Active in and out (marks) | `--mark` | Thin handles with I and O flags, above the bands. The range between them is hatched and outlined, never filled, so it reads over a band. |
| Saved clips (bands) | `--clip` | Translucent over the strip's full height, with solid edges, a solid bar along the bottom, and the clip's list number in a tab at the left end |

- Bands are `pointer-events: none`, so a drag that starts over one still scrubs. Only the bottom
  bar and the number tab (`[data-clip]`) select a clip. The hover tooltip comes from the
  pointer's x against the bands, which adds no listeners.
- The selected band has a grip just outside each edge (`[data-edge]`). Dragging one redraws the
  band, scrubs to the edge, and calls `onresize` with the new span when it ends. Only the selected
  band has grips, so a scrub that starts near another band never moves it. The grips hide while
  E edits the clip.
- A 5 s clip on a 22-minute file is about 4 px wide. The number tab shows when the next band
  starts at least a tab away. The I and O flags turn outward when the range is narrower than both.
- The status line under the timeline describes the tag step, the edit, the marks, or the selected
  clip, unless `say()` posted a message while the marks, the focus, and the tag step were the same
  objects. Each is `$state.raw` and every change replaces it, so any change clears the message.

## Selecting, editing, and tagging

`Editor.svelte` keeps the clip it acts on in `focus`: `none`, `selected`, or `editing`.

- Selecting a clip on its row or its band only moves the playhead to it. A clip you save becomes
  the selected clip. I, O, and mark drags always mark a new clip, and Enter saves a new clip. Liam
  asked for this on 2026-12-12, after I and O on a selected clip changed that clip.
- E, or Edit on a row, makes the selected clip `editing` and loads its span into the marks. Enter
  updates it and the button reads Update clip. Esc goes back to `selected` and clears the marks.
- The selected clip is the tag target.

The tag flow is `tagInput` in `src/lib/tags.ts`, a reducer over `TagStep`: `idle`, `player` (a
pending tag waits for its player), and `naming` (the quick-add field is open). An action opens a
pending tag and writes nothing. The tag is written when it gets a player, or none (Esc or another
action). The editor runs inputs through one promise chain (`feed`), so a key pressed while a tag
saves sees the step after it. When the selected clip changes, `settleTag` saves a pending tag with
no player. A failed write leaves the step as it was, so the same key retries.

The palette under the timeline is buttons that feed the same inputs. They prevent default on
mousedown, so they never take focus and Space and Enter keep working after a click.

`wrote(clipId)` runs after every write that works, undo and redo steps with server requests
included, and shows "✓ Saved" on the status line and the clip's row for two seconds. `failed()`
clears it and says "Not saved: <reason>".

## Undo

Cmd+Z and Cmd+Shift+Z (or Ctrl) step through `history` in `Editor.svelte`, built on
`src/lib/undo.ts`. In a text field the keys stay with the browser. The history lives in the
`Editor` component, which is keyed on the source, so a reload or another file starts it empty.

- `commit(label, views, server)` records an action. `views` is the editor state (`marks` and
  `focus`) before and after it. `server` holds the requests that reverse and
  replay its writes. Mark changes carry only views, and tag changes carry only requests. A handle
  drag records one entry when it ends.
- Every editor action that writes to the server must call `commit`. Otherwise undo skips it, and
  older entries can fail against rows they don't expect.
- Restores keep ids, because entries refer to clips, tags, and players by id. `POST /api/clips`
  takes an optional `id`, `note`, and `tags` (each with `id`, `actionId`, `points`, `playerId`).
  `POST /api/clips/<id>/tags` takes `actionId` and an optional `id`, `points`, and `playerId`.
  `POST /api/players` takes an optional `id`. A taken id is a 409.
- A completed tag is one entry. A player added in the name field and the tag they complete are one
  entry, and undo deletes the tag, then the player (`DELETE /api/players/<id>`). A band drag is
  one entry. Cmd+Z while a tag waits for its player cancels the tag and leaves the history alone.
- Steps run one at a time. A failed step clears the history and says why in the status line.
- Undoing a delete restores the clip, its note, and its tags, but not its `exports` row.

## Exports

`exportArgs` in `src/lib/ffmpeg.ts` builds both modes. Copy mode is the plan's
`-ss <in> -to <out> -i <raw> -c copy -avoid_negative_ts make_zero`. It starts at the keyframe
before the in point and can end a few frames late on footage with B-frames. Exact mode seeks to
the in frame's start, truncated to the microsecond, and keeps `out - in` frames. A half-frame
early seek made ffmpeg duplicate the first frame, so don't go back to it.

Every proxy and export maps only `0:v:0` and `0:a:0?` and passes `-write_tmcd 0`. GoPro files
carry `tmcd` and `gpmd` data streams, and the mp4 muxer rebuilds a timecode track from metadata
unless told not to.

## Test footage

`scripts/make-test-footage.sh` writes `GX010042.MP4` (75 s) and `GX020042.MP4` (62 s), 1080p60
H.264 with a 60-frame GOP and B-frames. Each frame shows its timecode and frame number, plus
the frame number as a 16-bit barcode along the bottom left (white is 1, most significant bit on
the left). Scripts read the barcode to prove which frame is on screen or in a file. The script
skips files that already exist.

## Verify a change

1. Run `npm test` and `npm run check`.
2. Open the page you changed on `http://127.0.0.1:5173` with the `browser` skill and look at the
   screenshot.
3. For any change to the editor, run
   `node scripts/verify-scrub.mjs http://127.0.0.1:5173/games/<id>/sources/<id> --barcode` on
   test footage, and again without `--barcode` on a real file. It prints playhead updates per
   second while dragging, pictures per second while shuttling (after a 250 ms startup), and seek
   latency. It also checks
   that every arrow-key step shows the next burned-in frame. On 2026-12-11 it measured 59.5 to
   59.9 playhead updates per second while scrubbing, with seeks at 4 to 7 ms. On 2026-12-12,
   with clip bands on the strip, one run per file measured 59.3 to 59.9, the display's 60 Hz
   ceiling, with seeks at 4 to 7 ms. Later that day, with the tag palette and the selected band's
   grips, one run per file measured 59.5 to 59.9, with seeks at 4 to 8 ms. It stops each shuttle
   with K, which toggles, so a shuttle that has already stopped at either end of the file would
   start playing again.
4. For export changes, export a test clip in both modes and check it with ffprobe. Exact mode
   must write `out - in` frames, and the first frame's barcode must equal the in frame.

To test without touching the user's library, run the server with `CLIPPER_LIBRARY=/tmp/<dir>`
on another port. To test the settings file itself, set `HOME` to a scratch folder instead. That
moves both `~/Clipper` and the settings file.

To test a failed write, run the production build
(`CLIPPER_LIBRARY=/tmp/<dir> HOST=127.0.0.1 PORT=<port> node build`) and stop it. Under
`npm run dev`, Vite reloads the page when the server comes back, which drops the editor's state.

## Known traps

- GoPro `creation_time` is a real UTC instant on the cameras seen so far. Game dates use the
  local date of it.
- The GoPro H.264 files seen so far have a 60-frame GOP with B-frames. The HEVC files have a
  30-frame GOP with no B-frames. Chrome plays both originals, and the editor still uses proxies.
- In ffmpeg 6.1, a `tile` output in the same pass as the proxy stops `-progress` until the end.
  That is why the sprite is a second pass.
- `vitest` runs `svelte-kit sync`, which makes the dev server reload open pages. Browser checks
  that run during a test run can lose their page.
- drizzle-kit 0.31 leaves `ON DELETE` off a foreign key that it adds with `ALTER TABLE ... ADD` in
  SQLite. Check the generated SQL. `drizzle/0001_footage_folders.sql` adds it by hand.
- The `sqlite3` command line runs with foreign keys off, so a delete there leaves orphan rows. Run
  `PRAGMA foreign_keys = ON;` first.
- Recordings group by `chapter_group` alone. Copies of one recording in two footage folders
  import as separate sources, and a game shows them as one recording with doubled chapters.
