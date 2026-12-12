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
| `scripts/make-test-footage.sh` | Writes the barcode test footage into `raw/`. See Test footage. |
| `node scripts/verify-scrub.mjs <editor url> [--barcode]` | Measures the scrubber in Chrome. See Verify a change. |

Install with `npm ci`. To add a package, run `npx npm@11.21.1 install <pkg>` (npm 11.4 crashes).
ffmpeg and ffprobe come from `PATH`, or from the `FFMPEG` and `FFPROBE` variables.

## Library layout

The library is `~/Clipper`, or `CLIPPER_LIBRARY`. `src/lib/server/library.ts` creates what is
missing.

| Path | Owner | Contents |
|---|---|---|
| `raw/` | The user | Original footage. clipper only reads it. Never write, move, or delete here. |
| `proxy/<sourceId>.mp4` | clipper | 720p scrubbing proxy |
| `thumbs/<sourceId>.jpg`, `.json` | clipper | Sprite sheet and its index (`SpriteIndex` in `src/lib/ffmpeg.ts`) |
| `clips/<date>-<name>/` | clipper | Exports |
| `clipper.db` | clipper | SQLite, WAL mode |

Everything except `raw/` can be deleted and rebuilt. To rebuild a proxy, set its source's
`proxy_status` to `pending`.

## Data shape

The schema is `src/lib/server/db/schema.ts`. The enums are in `src/lib/domain.ts`.

| Table | Holds |
|---|---|
| `games` | `date`, `name` (defaults to the date), `gym_id`, `team_a_id`, `team_b_id`, `notes` |
| `sources` | One video file: `path` (unique), `chapter_group` (GoPro clip number, or the file stem), `chapter_index`, probe facts, `recorded_at`, `proxy_status` (`pending`, `running`, `ready`, `failed`), proxy and sprite paths |
| `clips` | `source_id`, `game_id`, `in_s`, `out_s` in seconds within the source, rounded to milliseconds |
| `clip_tags` | `action` (`score`, `assist`, `block`, `steal`, `rebound`, `turnover`, `foul`, `other`), `player_id`, `points` (2 or 3, scores only) |
| `players`, `teams`, `gyms` | `players.hotkey` is a unique digit |
| `exports` | The latest export of each clip: `path`, `mode` (`copy` or `encode`) |

A clip covers frames `[in, out)`. The out frame is the first frame left out, so a clip's frame
count is `out - in`. A clip never crosses a chapter boundary.

## Code map

Pure functions with tests live in `src/lib/`. Routes and the ffmpeg runner only call them.

| Module | Does |
|---|---|
| `gopro.ts` | GoPro names (`GX010042.MP4` is chapter 1 of clip 0042) and video file filtering |
| `games.ts` | Puts a recording into the game whose nearest source is within 3 hours |
| `probe.ts` | Parses ffprobe JSON. Picks the first real video stream, skipping GoPro data streams and cover art. |
| `sources.ts` | Orders a game's chapters, and gives each source's offset on the game clock |
| `timecode.ts` | Frame math and `mm:ss.ff` formatting |
| `marks.ts`, `transport.ts`, `tags.ts` | Reducers for I/O marks, J/K/L shuttle, and the tag prompt |
| `clips.ts`, `sprite.ts` | Clip order and timeline lanes, sprite tile CSS |
| `ffmpeg.ts` | Every ffmpeg argument list, and `-progress` parsing |
| `exportName.ts`, `range.ts` | Export paths, HTTP `Range` parsing |
| `scrubber/player.svelte.ts` | The `Player` class that drives the `<video>` |
| `server/jobs.ts`, `server/ffmpeg-runner.ts` | The job queue and the ffmpeg child process |
| `server/importer.ts`, `server/queries.ts` | Import from `raw/`, shared reads |

Routes: `/` is the Library, `/games/[id]` is the Game page with export,
`/games/[id]/sources/[sid]` is the editor, and `/players` manages players, teams, and gyms. JSON
endpoints are under `/api`. `/media/{proxy,thumbs,raw}/<sourceId>` streams files with `Range`
support, which seeking depends on.

## The job queue

`src/lib/server/jobs.ts` runs one ffmpeg at a time inside the server process, at nice 10 so an
encode never slows the editor.

- Proxies are durable. The queue takes the lowest-id source with `proxy_status = 'pending'`. At
  startup, `running` rows go back to `pending`.
- Exports are in memory. They run before pending proxies but wait for a running one. A restart
  drops queued exports. The `exports` table keeps finished ones.
- A proxy job runs two ffmpeg passes. The first writes the proxy. The second reads only the
  proxy's keyframes to build the sprite.
- Outputs go to `.part` files and are renamed when ffmpeg exits 0.
- The encoder order is libx264, then h264_videotoolbox. On an M1 Pro, VideoToolbox was slower
  for these proxies (5.2 against 3.5 seconds per minute of 1080p30 HEVC).

Queue state is a `globalThis` singleton so Vite's hot reload never starts a second queue. If you
change the shape of that state, restart the dev server.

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
   59.9 playhead updates per second while scrubbing, with seeks at 4 to 7 ms.
4. For export changes, export a test clip in both modes and check it with ffprobe. Exact mode
   must write `out - in` frames, and the first frame's barcode must equal the in frame.

## Known traps

- GoPro `creation_time` is a real UTC instant on the cameras seen so far. Game dates use the
  local date of it.
- The GoPro H.264 files seen so far have a 60-frame GOP with B-frames. The HEVC files have a
  30-frame GOP with no B-frames. Chrome plays both originals, and the editor still uses proxies.
- In ffmpeg 6.1, a `tile` output in the same pass as the proxy stops `-progress` until the end.
  That is why the sprite is a second pass.
- `vitest` runs `svelte-kit sync`, which makes the dev server reload open pages. Browser checks
  that run during a test run can lose their page.
