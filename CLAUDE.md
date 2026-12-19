# CLAUDE.md for clipper

clipper cuts basketball footage into tagged clips. It is a SvelteKit app that runs on the user's
Mac, either in its own window as the Mac app (see The Mac app) or from the repo in Chrome. Nothing
is hosted: no Vercel, no auth. The Mac app ships as GitHub Releases. Product docs (brief, plans,
decisions) live in isengard under `apps/clipper/`. Write no plans here.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Dev server on `http://127.0.0.1:5173`. Opens the library, migrates, starts the job queue. |
| `npm run build && npm start` | Production server (adapter-node) on the same address. Run it from the repo root, where it finds `drizzle/`. `npm start` sets `BODY_SIZE_LIMIT=Infinity`, because adapter-node refuses bodies over 512 KB and uploads are whole videos. |
| `npm test` | Vitest on the pure functions in `src/lib/`. |
| `npm run check` | `svelte-check` types. |
| `npm run db:generate` | `drizzle-kit generate` after a schema change. The server runs new migrations at startup. |
| `scripts/make-test-footage.sh` | Writes the barcode test footage into the library's `raw/`. See Test footage. |
| `node scripts/verify-scrub.mjs <editor url> [--barcode]` | Measures the scrubber in Chrome. See Verify a change. |
| `node --experimental-strip-types scripts/verify-reel-sync.mjs [dir] [encoder]` | Renders a reel from generated footage and measures audio against video at every join. See Reels. |
| `node --experimental-strip-types scripts/verify-reel-music.mjs [dir]` | Mixes a generated song into a reel and measures it, then a click track starting 3 s in and 5 s before. `--reels <with song> <without> [gain]` measures two real reels instead, and `--beats <reel> <click song> <start s>` finds a rendered reel's clicks (`--clicks <file.m4a>` writes the click song). See Reels. |
| `node --experimental-strip-types scripts/verify-preview-music.mjs <highlights url with ?reel=<id>>` | Plays a draft with a song in Chrome and measures the song against the clips through play, pause, seeks, and a scrub. See The Highlights timeline. |
| `node --experimental-strip-types scripts/verify-reel-crop.mjs [dir] [encoder]` | Renders a reel with a held and a moving crop from generated footage and compares its frames with the source. `--library <dir> --reel <id>` checks a rendered reel instead. See Framing a line. |
| `node --experimental-strip-types scripts/verify-migration.mjs <library> [dir]` | Migrates a copy of a library's database and compares every row. See Migrations. |
| `node scripts/verify-timeline-joins.mjs <highlights url with ?reel=<id>>` | Plays a reel's timeline in Chrome and measures the cut at every join. See The Highlights timeline. |
| `node scripts/verify-loop.mjs <editor url with ?clip=<id>, or the Clips page with --card <id>> <in s> <out s> <fps>` | Loops a clip 30 times in Chrome and reads every frame on screen from Chrome's trace. See The editor and frame math. |
| `node --experimental-strip-types scripts/mock-google.mjs [port]` | Serves the mock of Google's endpoints for a dev server. See YouTube. |
| `npm run app` | Builds, fetches this Mac's ffmpeg and ffprobe into `electron/bin/`, and opens the Mac app on the build. Set `CLIPPER_LIBRARY` and `CLIPPER_SETTINGS` to use a scratch library. See The Mac app. |
| `npm run dist` | Builds `dist/clipper-<version>-universal.dmg`, one app for Apple silicon and Intel Macs. |
| `node scripts/verify-app.mjs <clipper.app or .> <scratch library> <video> [<second video>] [--song <YouTube URL>]` | Checks the Mac app end to end in its window. See The Mac app. |

Install with `npm ci`. To add a package, run `npx npm@11.21.1 install <pkg>` (npm 11.4 crashes).
ffmpeg and ffprobe come from `PATH`, or from the `FFMPEG` and `FFPROBE` variables. The Mac app sets
both to the builds it bundles.

## Library and footage

The library is the one folder clipper writes to. Footage is what clipper reads, and it can live
anywhere on the Mac.

At startup the server opens `CLIPPER_LIBRARY` if it is set, then the `library` path in the settings
file, then `~/Clipper` (`startingLibrary` in `src/lib/settings.ts`). Choosing a library on the
Import or Settings page writes the settings file. `openLibrary` in `src/lib/server/library.ts`
creates what is missing and runs new migrations.

The settings file is `~/Library/Application Support/clipper/settings.json`, or the file
`CLIPPER_SETTINGS` names (`settingsPath`). While `CLIPPER_LIBRARY` is set, the server never reads
or writes the file's `library`, and with no `CLIPPER_SETTINGS` it has no settings file at all, so
a test or a runner can't change the user's library or use their YouTube sign-in. A runner that
needs YouTube sets both. The keys:

| Key | Holds |
|---|---|
| `library` | The library the user chose |
| `youtube.clientId`, `youtube.clientSecret` | The Google OAuth client, type Desktop app, that the user made |
| `youtube.refreshToken`, `youtube.channelTitle` | Set by Connect, removed by Disconnect or when Google stops taking the token |

`saveSettings` in `src/lib/server/settings.ts` writes the keys it is given over the file's others
and replaces the file whole with mode 600. Never write the file another way. Before the publish job,
a library switch rewrote it as `{ library }` alone. Keys clipper no longer reads are in
`RETIRED_KEYS` (`src/lib/settings.ts`). `saveSettings` leaves them out, and the server's `init`
drops them at startup (`dropRetiredSettings`). `crop` held the Scoreboard preset from 2026-12-16
until Liam asked on 2026-12-18 to remove it.

| Path | Owner | Contents |
|---|---|---|
| `raw/` | The user | The library's first footage folder. Videos dropped on the Import page are copied in here (see Importing). |
| `proxy/<sourceId>.mp4` | clipper | 720p scrubbing proxy |
| `thumbs/<sourceId>.jpg`, `.json` | clipper | Sprite sheet and its index (`SpriteIndex` in `src/lib/ffmpeg.ts`) |
| `clips/<date>/`, `clips/<date>-<name>/` | clipper | Exports. A session someone named gets its name in the folder (`exportFolder`). |
| `reels/<slug>-<yyyymmdd>.mp4` | clipper | Rendered reels. See Reels. |
| `music/` | The user | Songs for reels: any `.mp3`, `.m4a`, `.wav`, or `.aac` file at its top level (`isMusicFile`). Add a song copies files in, and Download saves one from YouTube (see Songs from YouTube). |
| `tools/` | clipper | `yt-dlp`, its release tag in `yt-dlp.version`, and its `cache/`. Fetched on the first YouTube download. Can be deleted; the next download fetches it again. |
| `clipper.db` | clipper | SQLite, WAL mode |

Never write, move, or delete anything in a footage folder or in a file added on its own. There are
two exceptions. `POST /api/import` adds new files to the library's `raw/`, never over a file
already there, and deletes only a file it just wrote that ffprobe can't read. `DELETE
/api/videos/<id>` moves the one video the user confirmed to the Trash (see Deleting a video).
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
| `sessions` | `date` (`YYYY-MM-DD`, not unique), `name` (null until someone types one), `gym_id`, `notes`. See Sessions and facts. |
| `folders` | A footage folder: `path` (unique), `added_at`. Scans read it and its subfolders at any depth, skipping hidden entries and symlinks to folders (`listFolders`). |
| `sources` | One video file, read in place: `session_id`, `path` (unique), `file_name` (unique whatever the case, and the video's key in URLs), `folder_id` (null for a file added on its own), `missing`, `chapter_group` (GoPro clip number, or the file stem), `chapter_index`, probe facts, `recorded_at`, `proxy_status` (`pending`, `running`, `ready`, `failed`), proxy and sprite paths, and `zoom_defaults`, the rect each framing preset snaps to for the file's clips (`ZoomDefaults` in `src/lib/zoomDefaults.ts`), or null. See Framing a line. |
| `clips` | `source_id`, `session_id`, `in_s`, `out_s` in seconds within the source, rounded to milliseconds, and `crop`, the clip's framing as JSON (`Crop` in `src/lib/crop.ts`), or null for the full frame. A line takes it when a fill makes the line. See Framing a line. |
| `clip_tags` | `action_id`, `player_id` (null for a tag with no player), `points`, which only tags from before round 2 have (2 or 3). The app never sets it. |
| `actions` | `key` (one letter, unique), `label`, `sort`, and the action's own reel padding in seconds, `pad_before_s` and `pad_after_s`, each null to use the reel's (see Reels). 0002 seeded Score S, Assist A, Block B, Steal T, Rebound R, Turnover V, Move M. 0008 added Free throw (0.5 s before, 0.25 s after) and Ball movement (no padding of its own). The Players page edits them. |
| `players`, `gyms` | `players` has `name` and nothing about teams. When teams come back they belong to a session. Players had digit hotkeys until 0009. |
| `exports` | The latest export of each clip: `path`, `mode` (`copy` or `encode`) |
| `reels` | A highlight video: `name` (also its opening title and YouTube title), `filter` (JSON `ReelFilter`: `sessionIds`, `playerIds`, `actionKeys`, each empty for all, and `excludeClipIds`), `pad_before_s`, `pad_after_s`, `order` (`time`, `player`, `shuffle`), `audio` (`original`, `none`), `title_s` (0, 1.5, 2, or 3; 0 is no title), `music_path` (a file name in `music/`, or null), `music_gain`, `original_gain` (the clips' sound under the song, 1 with no song), `music_start_s` (the reel time of the song's first sample, negative when the reel opens partway into the song, 0 with no song), `status` (`draft`, `queued`, `rendering`, `ready`, `failed`), `progress`, `path`, `duration_s`, `error`, `rendered_at`, `youtube_id`, `youtube_privacy` (what the next upload asks for, then what YouTube set), `youtube_uploaded_at`, `lost_lines` (lines a draft lost to deleted clips, until its lines are next saved). A reel's `filter`, `order`, and padding are its fill, what made its lines, and the rest are its render options. See Drafts and lines. |
| `reel_clips` | A reel's lines: `reel_id`, `clip_id`, `position`, the `in_s` and `out_s` of the clip's source that the line plays, and `crop`, the line's framing as JSON (`Crop` in `src/lib/crop.ts`), or null for the full frame. It starts as the clip's `crop`. Keyed on `(reel_id, position)`. A clip is on a reel once. |

A clip covers frames `[in, out)`. The out frame is the first frame left out, so a clip's frame
count is `out - in`. A clip never crosses a chapter boundary.

A clip's number counts within its video (`clipNumbers` in `src/lib/clips.ts`), so a video's first
clip is clip 1 wherever it shows. A clip's name is computed, never stored, by the functions in
`src/lib/clips.ts`. Until 2026-12-16 a name counted each player's tags of an action across the
session ("Linh Assist 1 + John Score 1"), and Liam found the count read like part of the name.

- `clipTitle` is the clip's players in tag order, each once, joined with commas: "Dan, Andrew". A
  clip's assist and score read passer → scorer, "Linh → John", whichever was tagged first, since 7
  of Liam's clips had the score tagged before the assist. With no player it is "Clip 4", from the
  clip's number.
- `clipActions` is its actions, each once, in tag order: "Assist, Score".
- `clipName` is the one-line form: "Linh → John · Assist, Score", "Clip 4 · Score", or "Clip 4".
  Places that show only text use it: Highlights' lines and reel candidates, the Clips page's text
  search, the timeline's tooltips, and the editor's status line.
- `playerNames` says what titles and chips call each player: the first name, or with the next
  word's initial ("Dan T") when another player has the same first name, or the whole name when
  that still matches. Callers pass a whole session's tags, so one name is one player in a session.
- `chipLabel` is a tag's chip with that name: "Score · Liam".

Export file names number clips across the session and slug the players and actions with "to" for
the arrow, such as `03-10-52-liam-to-tony-assist-score.mp4` (`exportFileName`).

`parseAction` in `src/lib/actions.ts` refuses a key another action holds and the letters the
editor uses (`RESERVED_KEYS` in `src/lib/domain.ts`: E, I, J, K, L, O). Deleting an action that
tags use is refused with the count.

`sources.missing` is null when clipper can read the file. `gone` means the last scan didn't find
the file. The next scan that finds it clears the flag, so a file on an unplugged drive comes back
by itself. `removed` means the user removed its folder or file from Footage, and only adding that
folder or file again clears it. A missing source keeps its clips, proxy, and sprite, and the queue
skips it. `reconcile` in `src/lib/footage.ts` holds these rules.

A file can also come back at another path. When a scan finds a file at a path no source has, and a
source with that name (whatever the case) has no file at its own path, the scan reattaches the
source to the file. The source takes the file's `path` and `folder_id`, and `missing` clears. The
file must be the source's `size_bytes`, or ffprobe must give a length within 0.1 s of the source's
(`SAME_LENGTH_S`), which covers a re-export of the same recording. Any other file with that name is
skipped as "a different file with this name", and nothing is imported. The first file that matches
wins, and a second copy is skipped as a name the library has. A source whose file is still at its
path is never reattached, and a `removed` source whose file is gone does reattach. Nothing else
changes, so the proxy, sprite, clips, tags, and reel lines stay and nothing encodes again. Liam asked
on 2026-12-18 to delete originals after rendering and put them back later anywhere under `raw/`.

Every scan reads each folder, imports new files, and reconciles the sources it already has. It
runs on each Videos page load and on Rescan. The first time a library opens with this schema,
its `raw/` becomes its one folder. `PRAGMA user_version = 1` records that, so removing `raw/`
later sticks.

### Migrations

`migrateSafely` in `src/lib/server/library.ts` runs them when a library opens. drizzle runs every
pending migration in one transaction, where `PRAGMA foreign_keys` does nothing, so it turns foreign
keys off first. With them on, rebuilding `players` cleared the player on every tag of a copy of
Liam's library, and rebuilding `games` (now `sessions`) would delete its clips. Before migrating an
existing library it copies `clipper.db` to `clipper-before-<when>.db` beside it. It stops if the
migration breaks a reference that wasn't broken before.

Dropping a column that has a foreign key rebuilds its table. drizzle-kit's SQL for that is wrong
here. It adds `NOT NULL` columns with no data and doesn't move data between columns. Write those
migrations by hand, as `drizzle/0002_actions_table.sql` does, and keep the snapshot drizzle-kit
writes. drizzle-kit asks about renames and fails without a terminal, so run `npm run db:generate`
in a terminal. Test a migration on a copy of a real `clipper.db` (with its `-wal` and `-shm`) and
compare every row before and after.

`drizzle/0004_reels.sql` only creates `reels` and `reel_clips`. Its SQL is drizzle-kit's, reordered
so `reels` comes first, with the boolean defaults written as `1`.

`drizzle/0003_sessions.sql` renames `games` to `sessions` first, so SQLite rewrites the foreign
keys in `sources` and `clips`, then renames `game_id` and rebuilds `sessions` without `date`. Its
snapshot came from `drizzle-kit generate` run with an empty `out` folder, which asks nothing, with
`prevId` set to 0002's `id`. `npm run db:generate` then reports no changes. The snapshots of 0005
and 0006 were made the same way.

`drizzle/0005_simplify.sql` regroups every video into the session of the day it was recorded
(`date(recorded_at, 'localtime', '-4 hours')`, the same day `sessionDate` computes). Each day keeps
the id, first gym, and notes of the old sessions it draws from, and the first day of each old
session keeps its id. It maps the session ids in every reel's filter to the new ones, deletes
sessions with no videos, renames a second file with a name another source has to
`<stem> (<id>)<ext>`, adds the case-insensitive unique index on `file_name`, and drops the reels'
`title_card` and `captions`. It drops `sessions.name`, and `drizzle/0006_session_names.sql` adds
it back as null, so every existing name becomes the date written out. 0006 also drops the unique
index on `date`, so a second run on one day can be its own session. Migrating a copy of Liam's
library kept 19 clips, 9 tags, and every clip, tag, export, and reel snapshot row identical.

`drizzle/0007_publish.sql` adds the title, music, and YouTube columns to `reels` with `ALTER TABLE`.
Its statements are drizzle-kit's, which asked nothing, with a comment added, and the snapshot is the
one drizzle-kit wrote. `scripts/verify-migration.mjs` migrated a copy of Liam's library with it: 36
clips, 52 tags, and 34 reel snapshot rows before and after, every row identical, no broken
references.

`drizzle/0008_action_padding.sql` adds `pad_before_s` and `pad_after_s` to `actions` with drizzle-kit's
`ALTER TABLE` statements, then inserts Free throw and Ball movement by hand. Each insert is skipped
when an action has that name, whatever the case. Free throw takes F and Ball movement takes M, or
the first free letter of F W G H N P Q U X Y Z when that one is taken. A new library has Move on M,
so its Ball movement is W. Liam's library had deleted Move, so it got F and M.

`drizzle/0009_drop_player_hotkeys.sql` is drizzle-kit's: `DROP INDEX` on the hotkey's unique index,
then `ALTER TABLE players DROP COLUMN hotkey`. SQLite drops an unindexed column with no foreign key in
place, so no table is rebuilt and every player keeps its id. `verify-migration.mjs` compares rows on
the columns both sides have, lists the columns a migration adds or drops, and prints rows added
after the old ones instead of counting them as changes. On a copy of Liam's library, 0008 and 0009
kept 55 clips, 77 tags, 16 players, and 65 reel snapshot rows identical, with no broken references.

`drizzle/0010_draft_lost_lines.sql` is drizzle-kit's `ALTER TABLE reels ADD lost_lines`, which
asked nothing. On a copy of Liam's library it kept 59 clips, 85 tags, 7 reels, and 78 reel line
rows identical, with no broken references.

`drizzle/0011_line_crop.sql` is drizzle-kit's `ALTER TABLE reel_clips ADD crop`, which asked
nothing. On a copy of Liam's library it kept 59 clips, 86 tags, 8 reels, and 94 reel line rows
identical, with no broken references.

`drizzle/0012_clip_crop.sql` is drizzle-kit's `ALTER TABLE clips ADD crop`, which asked nothing. On
a copy of Liam's library it kept 99 clips, 133 tags, 9 reels, and 134 reel line rows identical, with
no broken references.

`drizzle/0013_old_titles.sql` is a hand-written `UPDATE`, with a snapshot that is 0012's under a new
id. 0007 gave every reel `title_s` 2, so the preview showed a title on reels whose files have none:
those rendered after `d7f9b3f` dropped title cards (2026-12-12 18:39:44 UTC) and before 20:00 UTC,
when the publish job's titles had shipped. It sets their `title_s` to 0. Liam's reel 1, from
12:07 UTC, opens with the old title card and keeps 2. On a copy of Liam's library it changed reels 2
and 4 from 2 to 0 and kept every other row identical, with no broken references.

`drizzle/0014_zoom_defaults.sql` is drizzle-kit's `ALTER TABLE sources ADD zoom_defaults`, which
asked nothing. `verify-migration.mjs` ran it on a scratch library of the test footage (2 sources, 5
clips) and kept every row identical, with no broken references. It has not run on a copy of Liam's
library.

`drizzle/0015_music_start.sql` is drizzle-kit's `ALTER TABLE reels ADD music_start_s`, which asked
nothing. `verify-migration.mjs` ran it on a copy of a scratch library of the test footage (2
sources, 4 clips, 2 reels, 8 reel line rows), rolled back to 0014. Every row stayed identical, both
reels took 0, and no reference broke. It has not run on a copy of Liam's library.

## Code map

Pure functions with tests live in `src/lib/`. Routes and the ffmpeg runner only call them.

| Module | Does |
|---|---|
| `gopro.ts` | GoPro names (`GX010042.MP4` is chapter 1 of clip 0042) and video file filtering |
| `settings.ts` | Parses the settings file, says where it is (`settingsPath`), and picks the starting library |
| `footage.ts` | `reconcile` decides what a scan changes: which sources go missing or come back, which reattach to a file at a new path, and which found files are new. `toMeasure` lists the files whose length decides a reattach. |
| `browse.ts` | What the folder browser lists |
| `sessions.ts` | A recording's day (`sessionDate`, with the day starting at 4 am), a session's name (`sessionName`, the typed name or the date written out by `dateName`), what a typed name stores (`typedName`), a session's filter chip (`sessionLabel`, the short date from `shortDate` and the gym), and the `/sessions/<id>` and `/videos/<fileName>` URLs |
| `probe.ts` | Parses ffprobe JSON. Picks the first real video stream, skipping GoPro data streams and cover art. |
| `sources.ts` | Orders a session's chapters, and gives each source's offset on the session clock |
| `timecode.ts` | Frame math and `mm:ss.ff` formatting |
| `marks.ts`, `transport.ts`, `tags.ts` | Reducers for I/O marks, J/K/L shuttle (K and Space toggle play), and the tag flow (`tagInput`). `tags.ts` also ranks the players for a typed name (`rankPlayers`). |
| `tagflow.svelte.ts` | `TagFlow`, the type-to-tag flow the editor and the Highlights timeline share, with the page's undo, status line, and reload passed in as a host. Also `call`, the JSON request both use |
| `undo.ts` | The undo history of the editor and of the Highlights timeline: entries with `undo` and `redo` thunks, capped at 100. A new action drops the redo branch. |
| `clips.ts`, `sprite.ts` | Clip order, clip numbers within a video (`clipNumbers`), timeline lanes, and clip names (`clipTitle`, `clipActions`, `clipName`, `playerNames`, `chipLabel`), sprite tile CSS in pixels (`spriteTile`) or in percentages for a box of any size (`fluidTile`) |
| `clipFilter.ts` | The Clips page: a clip as a card (`ClipCard`), the filter (`filterClips`, which uses `matchClips`), each chip's count (`chipCount`), the sorts (`sortClipsBy`), the page's URL (`readClipQuery`, `clipsUrl`), and Create highlight's link (`highlightsUrl`) |
| `actions.ts` | Checks an action's key, name, and reel padding (`parseAction`) |
| `ffmpeg.ts` | Every ffmpeg argument list (the opening title, reel parts, and the concat with its song mix included), the title's layout (`titleLines`, and `titleLayout` with each line's baseline, which the Highlights player draws too), and `-progress` parsing |
| `reels.ts` | A reel's filter and spec, and the lines a fill makes: `matchClips`, `clipPadding`, `padSpan`, `paddedSpan`, `orderClips`, `reelLines`, the 30 fps length with the title (`reelDuration`), `reelName`, `fillSummary`, `copyName`, `reelDates`, `reelFileName`, `parsePadding`, and `parseReelSpec` |
| `timeline.ts` | A reel's lines: the line a fill makes of a clip (`clipLine`), `sameLine`, `trimLine`, `moveLine`, `removeLines`, padding every line again (`repadLines`), the strip's selection (`Selection`, `pickLine`, `allLines`, `keepSelected`), the reel clock (`lineLength`, `timelineDuration`, `lineStarts`, `lineAt`, `reelTimeOf`), the strip's layout (`stripSegments`, `xOfTime`, `timeOfX`), and `parseLines` for the lines PUT |
| `ruler.ts` | The Highlights strip's time ruler: the tick interval (`rulerStep`) and the ticks (`rulerTicks`) |
| `crop.ts` | A line's or a clip's framing (`Rect`, `Crop`): the overlay's rect math (`fitRect`, `moveRect`, `zoomRect`, `resizeRect`), `sameCrop`, the rect at a moment of a line (`rectAt`), the Highlights player's transform (`cssTransform`), the editor's (`letterbox`, `boxTransform`), the render's filters (`cropFilter`, `frameSize`), the source rows under a rect (`effectiveHeight`, `zoomReadout`), the badge (`cropBadge`) and words (`cropLabel`, and `cropSummary` for the editor's folded Framing row), and `parseRect` and `parseCrop` for requests |
| `framing.svelte.ts` | `framingClipboard`, what Copy framing took, for Paste framing on Highlights and in the editor |
| `zoomDefaults.ts` | A video's zoom defaults (`ZoomDefaults`): the presets (`ZOOM_PRESETS`), one preset's saved rect (`zoomDefault`), saving or clearing one (`setZoomDefault`), the preset a rect is at (`presetOf`), and `parseZoomDefault` for the PUT |
| `draft.svelte.ts`, `reelplayer.svelte.ts` | `DraftLines`, a reel's lines as the Highlights page edits them, with the strip's selection, undo, and the save 300 ms after each edit. `ReelPlayback`, which plays the lines from the proxies on two `<video>` elements and says what each shows (`shown`), and `SongFollower`, which plays the song on an `<audio>` in step with it |
| `music.ts` | Which files are songs (`isMusicFile`, `songs`) and their types, a song with its length (`Song`) and title (`songTitle`), the render's filters for the song's start (`musicFilter`), and the music lane's math: each play of the song on the reel (`musicSpan`), its start held to the reel (`clampMusicStart`) and snapped to cuts (`snapMusicStart`), where in the song the reel is (`songTimeAt`), and the readout (`songClock`) |
| `ytdlp.ts` | Songs from YouTube: which links are one video (`parseVideoUrl`), the yt-dlp arguments (`ytdlpArgs`) and the lines clipper reads back (`readLine`), why a download failed (`songFailure`), the latest release and its checksum (`parseRelease`, `checksumFor`), and the status line (`songStatus`) |
| `youtube.ts` | What the browser may know of YouTube (`youtubeState`), an upload's checks (`parseUpload`), its body (`videoResource`), its description (`uploadDescription`), and the resumable `Range` (`nextByte`) |
| `exportName.ts`, `range.ts` | Export paths, HTTP `Range` parsing |
| `updates.ts` | Check for updates: version order (`isNewer`) and GitHub's newest release against the running version (`updateCheck`) |
| `facts.ts` | Each video's and session's facts, what its row says (`videoState`) and whether it plays (`playable`), and the Videos page's sessions built from rows (`groupSessions`) |
| `library.ts` | `count`, and each session's tint on the Videos page (`sessionTints`) |
| `videos.ts` | What Delete asks (`deleteQuestion`), and the client call that asks and deletes (`deleteVideo`) |
| `upload.ts` | Which dropped files to copy, and whether they fit (`checkUploads`) |
| `import.svelte.ts` | `Importer`, the client side of copying files in, and `dropFiles`, which makes the window a drop target |
| `jobs.svelte.ts`, `browse.svelte.ts` | Proxy progress polling (`ProxyWatch`), and the folder browser any page can open (`browse`) |
| `scrubber/player.svelte.ts` | The `Player` class that drives the `<video>` |
| `server/jobs.ts`, `server/ffmpeg-runner.ts` | The job queue and the ffmpeg child process |
| `server/library.ts`, `server/switch.ts` | Open the library and hold it, and switch libraries while the server runs |
| `server/importer.ts`, `server/queries.ts` | Footage scans, single-file imports, and copied files (`importCopied`). Shared reads, including `sessionOverview`, every clip as a Clips page card (`clipCards`), and the players by most recent tag (`recentPlayerIds`) |
| `server/sessions.ts`, `server/uploads.ts`, `server/footage.ts` | The session a new recording joins (`sessionFor`) and `dropEmptySessions`, the upload check against the open library, and the footage list |
| `server/videos.ts` | Deleting a video (`deleteVideo`): the Trash, the rows, and its proxy and sprite |
| `server/reels.ts`, `server/render.ts` | Every clip as a reel candidate, the preview, drafts and their lines (`createDraft`, `fillDraft`, `repadDraft`, `saveLines`, `updateDraft`, `queueDraft`, `copyReel`, `noteLostLines`), reels with live render and upload state (`liveReels`), and the reel render job (`renderReel`) |
| `server/storage.ts` | What each part of a library takes on disk (`libraryBytes`) |
| `server/settings.ts`, `server/music.ts` | Reading and writing the settings file (`readSettings`, `saveSettings`, `dropRetiredSettings`). The songs in `music/` (`listSongs`), and with their lengths from ffprobe, probed once per file, size, and modified time (`listSongLengths`) |
| `server/ytdlp.ts` | Getting and updating yt-dlp (`ensureYtdlp`, `updateYtdlp`), and the song download job (`downloadSong`) |
| `server/google.ts`, `server/google-mock.ts` | Google's OAuth and YouTube upload protocol, with the endpoints as an argument. The mock that stands in for them |
| `server/youtube.ts` | Connecting and disconnecting, access tokens, and the upload job (`uploadReel`) |

Routes: `/` is the Videos page, `/clips` lists every clip, `/sessions/[id]` is the session page with its videos and
export, `/videos/[name]` is the editor for the video with that file name (any case), `/import` is
the import page, `/highlights` builds and lists reels, `/players` manages players, actions, and
gyms, and `/settings` shows where the library keeps things. `/sessions/[id]/sources/[sid]`, the
editor's old address, redirects to `/videos/<fileName>`, and `/games/...` redirects to
`/sessions/...`. The form actions in `src/routes/+page.server.ts` (rename a session, move
a video, footage folders, library path) are posted to `/?/<action>` from any page. JSON endpoints
are under `/api`. `/api/browse` lists a folder on the Mac for
`src/lib/components/FolderBrowser.svelte`, because a browser can't return a folder's path from
its own picker. `/media/{proxy,thumbs,raw}/<sourceId>` and `/media/reel/<reelId>` stream files with
`Range` support, which seeking depends on. The reel endpoints are listed under Drafts and lines.
`DELETE /api/videos/<id>` deletes a video, and `PUT /api/videos/<id>/zoom-defaults` saves or
clears one of its zoom defaults (see Framing a line). `POST /api/reveal` opens an export, a reel, or one of
the library's folders in Finder. `GET` and `POST /api/music` list songs with their lengths and copy one in,
`POST /api/music/youtube` queues a song from a YouTube link and `DELETE /api/music/youtube/<id>`
stops it (see Songs from YouTube), and `/media/music/<name>` streams one. The YouTube routes are under `/api/youtube` and
`/api/reels/<id>/youtube`. See YouTube.

## The job queue

`src/lib/server/jobs.ts` runs one ffmpeg at a time inside the server process, at nice 10 so an
encode never slows the editor.

- Proxies are durable. The queue takes the lowest-id source with `proxy_status = 'pending'` that
  isn't missing. When a library opens, its `running` rows go back to `pending`.
- Exports are in memory. They run before pending proxies but wait for a running one. A restart
  drops queued exports. The `exports` table keeps finished ones.
- Reels are durable, like proxies. The queue takes the lowest-id reel with `status = 'queued'`
  after exports and before proxies. When a library opens, its `rendering` reels go back to
  `queued`, and a stopped render does the same. `stopReel` stops a reel only if it is the one
  running.
- A proxy job runs two ffmpeg passes. The first writes the proxy. The second reads only the
  proxy's keyframes to build the sprite.
- Outputs go to `.part` files and are renamed when ffmpeg exits 0.
- Uploads to YouTube have their own lane, one at a time beside ffmpeg's, since they wait on the
  network and would hold proxies and renders for minutes. They are in memory, like exports:
  `UploadState` is `queued`, `uploading` with a fraction, `done` with the privacy YouTube set, or
  `failed` with why. The reel row keeps finished ones. Delete and a library switch stop
  a reel's upload (`stopUpload`, `holdJobs`).
- Song downloads from YouTube have a lane of their own too, one at a time, in memory. A job is a
  `SongJob`: `queued`, `fetching` yt-dlp (or updating it), `downloading` with the title once known
  and a fraction, `done` with the file and whether it was already there, or `failed` with why.
  `GET /api/jobs` lists them under `songs`. Stop and a library switch stop one (`stopSong`,
  `holdJobs`). The lane is its own `globalThis` singleton, `clipperSongs`.
- The encoder order is libx264, then h264_videotoolbox. On an M1 Pro, VideoToolbox was slower
  for these proxies (5.2 against 3.5 seconds per minute of 1080p30 HEVC).

The open library, the queue state (uploads included), the running scan, and YouTube's sign-ins and
access token are `globalThis` singletons, so Vite's hot reload never opens a second database or
starts a second queue. If you change the shape of any of them, restart the dev server.

## Reels

A reel is a list of lines rendered as one video: an opening title, then each line's span of its
clip's source, joined with nothing drawn on them, with an optional song under them. A filter over
every clip in the library fills the lines, and the user edits them on the Highlights page before
rendering. Liam asked on 2026-12-16 to preview a reel and adjust it before it renders.

Everything the user reads calls a reel a highlight: page text, buttons, titles, aria labels, the
errors the pages show, and `README.md`. Liam asked on 2026-12-18 whether reels were highlights.
Code, routes, the database, and the `reels/` folder keep "reel".

The Highlights page, top to bottom, is Fill, the player with the selected line's framing beside
it (see Framing a line), the timeline (see The Highlights timeline), Options, Render, and the
Highlights list. Fill has the Session, Player, and Play type chips (a session chip's text is
`sessionLabel`), Order, the count and length the chips match (`GET /api/reels/preview`), and Fill
timeline. After a fill it folds to one line from `fillSummary`, "Thursday, July 9 · Liam · Score ·
12 clips", which opens it again. Options are Title, Audio, Music, and Name. The padding is in the
timeline's header (see The Highlights timeline), and a fill uses the draft's. A new reel pads each
clip 1 s before and 0.5 s after (`DEFAULT_SPEC`). A saved reel keeps its own padding. An action's
own padding overrides the reel's (see Matching and padding). Liam asked on 2026-12-18 for the
padding in the timeline, where he could find it.

**Drafts and lines.** A reel starts as a draft (`status = 'draft'`), whose `reel_clips` rows are
its lines. A line is `{ clipId, inS, outS, crop }`. Its span is on the clip's source, on whole
frames, at least one frame long, anywhere in the file, and `crop` is its framing (see Framing a
line). A fill makes each line the clip's padded span, framed as the clip is (`clipLine` on
`reelLines`). From then on the line and its clip are separate. Changing the clip in the editor
doesn't change the line, and Reset to clip goes back to the clip's padded span and crop as they are
now.
Deleting a clip deletes its lines through the foreign key. Before it does, `noteLostLines` counts
them on each draft in `lost_lines`, and the timeline says so until the lines are next saved. The
reel's `filter`, `order`, and padding are the fill that made the lines. The filter and order change
only when the user fills again, and the padding when the user fills or changes it in the timeline's
header, which pads every line again. `excludeClipIds` lives in the filter, so a clip left out stays
out of a refill.

| Endpoint | Does |
|---|---|
| `GET /api/reels` | Every reel, newest first, with live render and upload state (`liveReels`) |
| `POST /api/reels` | Makes a draft from `{ name, ...spec }`, its lines filled from the clips the spec matches, and returns it. An empty name stays empty, and the reel takes `reelName` when it is queued. |
| `GET /api/reels/<id>` | The reel with its lines (`reelWithLines`) |
| `PATCH /api/reels/<id>` | A draft's name and render options. Fields left out keep their values. |
| `PUT /api/reels/<id>/lines` | Replaces a draft's lines with the list in the body (`parseLines`, which reads each crop with `parseCrop`). A line whose clip is gone is dropped and counted in the reply. |
| `POST /api/reels/<id>/fill` | Fills a draft's lines again from `{ filter, order, padBeforeS, padAfterS }` and keeps those as its fill |
| `PUT /api/reels/<id>/padding` | Saves a draft's `{ padBeforeS, padAfterS }` (`parsePadding`) and pads every line again from its clip in the same transaction (`repadDraft`, `repadLines`), replacing hand trims. Each line keeps its place and crop. Returns the reel with its lines. |
| `POST /api/reels/<id>/render` | Queues a draft that has lines, and refuses one with a line whose video is offline (`offlineNote`) |
| `POST /api/reels/<id>/copy` | A new draft with a queued or rendered reel's lines, fill, and options, named by `copyName`: "<name> 2", or the next free number |
| `DELETE /api/reels/<id>` | Deletes a reel and its file, or discards a draft |
| `GET /api/reels/preview` | What a spec would fill: its lines, the clips left out, the length, and the default name |

Every change but DELETE refuses a reel that isn't a draft with a 400. A queued reel's lines are the
snapshot the job renders, so a render that restarts after a library switch or a server restart cuts
the same spans, and a reel never changes once queued. The page keeps it open read-only with Edit a
copy. `?session=`, `?player=`, and `?action=<key>` (each repeatable, as `highlightsUrl` writes them)
make a filled draft in the page's load and redirect to `?reel=<id>`, so Create highlight lands on a
ready preview and a reload makes no second draft. With none of them and no `?reel=`, the page opens
empty. Delete removes the row first, then stops the render, then deletes the file, so the stopped
job finds no row to requeue. Deleting a video deletes its clips' lines and keeps the reel's file.

**Matching and padding.** A clip matches when one of its tags has a chosen player and a chosen
action (empty lists match everything). `clipPadding` picks each clip's padding. It is the reel's,
except on a side where one of the clip's tagged actions has its own padding. There the smallest of
those actions' values wins, so a free throw stays tight on a clip that is also tagged with a wider
action. Every tag counts, including tags with no player and tags the filter didn't match. Each
`ReelTag` carries its action's padding. `padSpan` widens a clip by that padding, rounds each end to
a whole source frame, and clamps it to the source file, which is one chapter. Padded clips can
overlap, and the overlap plays twice. Liam asked on 2026-12-16 for free throws cut tighter.

**Render pipeline** (`renderReel` in `src/lib/server/render.ts`):

1. With `title_s` above 0, the first part is the opening title (`reelTitleArgs`). It takes the
   first clip's first frame with the same seek and scaling as that clip's part, framed by the
   start rect of that line's crop, holds it for
   `title_s` seconds, darkens it, and draws the reel's name in Arial Bold (`titleLines` sets one
   line, or two past 28 characters). It fades in from black over 0.4 s, and the darkening and the
   name fade out over the last 0.5 s, so it opens onto clip 1's first frame. Its audio is PCM
   silence of the same length. The name and the font path go into `drawtext` escaped by
   `filterValue`, with `expansion=none`, so any character in a name draws as itself. The darkening
   is `lutyuv`, which moves luma toward 16 and chroma toward 128 by the same share, 0.38 kept.
   That is black at 0.62 over the frame, and the colour stays. Until 2026-12-18 it was `drawbox`
   at `black@0.62` on yuv420p, which turned pure red into (30, 28, 24), so every title rendered
   before then is grey.
2. Each clip is encoded as one part into a temp folder from `mkdtemp`. A part (`reelClipArgs`) is
   cut from the original. It seeks
   to the start of its in frame, truncated to the microsecond, and writes `partFrames` whole frames
   at 30 fps (`fps=30`, then scale and pad to 1920x1080 or cut the line's crop and scale it to
   1920x1080, limited range, BT.709 tags), so its first frame
   is the padded in frame. Audio is resampled to 48 kHz stereo PCM, padded, and cut to the same
   length. A source with no audio gets silence from `anullsrc`.
3. The concat demuxer joins the parts (`reelConcatArgs`). It copies the video and encodes the audio
   to AAC 160k once, into `<slug>-<yyyymmdd>.part.mp4`, which is renamed when ffmpeg exits 0. A name
   another file holds gets `-2`, `-3`. A song is
   mixed in here (`musicGraph`), so the parts keep their PCM audio. The song input loops
   (`-stream_loop -1`). It is stamped again by sample count and put at `music_start_s` by
   `musicFilter`. A song that starts late gets `adelay` by whole samples, and one that began before
   the reel gets `atrim=start_sample` and a fresh stamp. Then it is cut to the reel's length, faded
   out over the last 2 s, and summed with the clips' sound at `original_gain` by `amerge` and `pan`.
   A song missing from `music/` fails the render before any part is encoded.
4. The temp folder is deleted whether the render worked or not.

Progress is by part. The parts take 97% and the concat the rest. `GET /api/reels` reports the
running part, and the page shows it as "Opening title", "Clip 3 of 14", or joining.

Why the parts look like this:

- **A move is `perspective`, not `crop`.** ffmpeg fixes `crop`'s size when the filter starts, so a
  push-in can't change it, and a `crop` position on whole even pixels steps through a slow pan.
  `perspective` with `eval=frame` maps the rect at each frame onto the whole picture to a fraction
  of a pixel. It counts output frames in `on` from 1, so its expressions use `on-1`. Without that,
  every frame of a move showed the next frame's rect.

- **PCM, not AAC, in the parts.** Every AAC part carries 1024 priming samples, and joining AAC parts
  with `-c copy` delays the audio at every join. On `verify-reel-sync.mjs` that put the audio 169 ms
  late after five clips. PCM parts hold every join within 6 ms.
  The rise inside each clip, about 1 ms a second, is 29.97 fps footage played at 30.
- **One encoder per reel.** VideoToolbox goes first. On an M1 Pro it encoded an 8-second part in
  1.55 to 1.67 s where `libx264 -crf 18 -preset fast` took 1.8 to 2.4 s, at the same SSIM against
  the source (0.9912 and 0.9913), with files 27% to 55% larger. Parts from one encoder share their
  H.264 parameter sets whatever the source, but the two encoders' sets differ, so if a part fails
  the whole reel starts again on libx264.
- **Rate.** On 2026-12-12 a 14-clip, 2:11 reel of Liam's 1080p30 footage rendered in 28.4 s
  (4.62 times real time) at nice 10. About a third of each part is decoding.

Why the song mix looks like this. Each came from `verify-reel-music.mjs`, which checks that the
reel's audio is as long as its video to 5 ms:

- **Stamped again.** Looping an mp3 leaves a gap in its timestamps at each loop, about 25 ms for the
  test tone, so a song cut by time came out short. `asetpts=N/SR/TB` stamps it by sample count
  first.
- **amerge and pan, not amix.** With the video copied, `amix` in ffmpeg 6.1 cut 27 to 70 ms off the
  end of the reel's audio in every shape tried but one, a song that ended before the reel. `amerge`
  and `pan` kept every sample in each shape.
- **The start in samples.** `musicFilter` counts the offset in samples at 48 kHz, so the song's first
  sample lands exactly. On 2026-12-19 `verify-reel-music.mjs` put a 7.5 s AAC click track 3 s into a
  19 s reel and 5 s before it, and every click landed within 0.04 ms of where the start puts it,
  loops included. Two reels rendered by the app at +3 s and −5 s measured within 0.02 ms with
  `--beats`.
- **A looped AAC song loses its first frame at each seam.** With `-stream_loop -1`, an `.m4a` song
  restarts without its priming frame, so about 23 ms after each seam comes out near silent (a click
  there peaked at 0.012 against 0.805 in the same song as `.wav`). The first play is whole. The
  click track keeps its clicks off the seam for this reason.

A reel's length is the title's frames plus the sum of its padded spans, each cut to whole 30 fps
frames (`reelDuration`). Liam's three July clips at 1.5 s padding span 23.957 s and render as 718
frames, 23.933 s, or 778 frames and 25.933 s with a 2 s title. On that reel, every frame from 2.0 s
on equals the same reel rendered with no title.

## The Highlights timeline

The page's player and timeline show the open reel's lines. `DraftLines` (`src/lib/draft.svelte.ts`)
holds them as the page edits them. Every edit replaces `lines` and is one undo step, and
`PUT /api/reels/<id>/lines` saves them 300 ms after the last edit, while the page shows Saving. A
drag shows its lines live and records one step when it ends. `settled` is the lines without a drag
in progress, which the player plays. Navigating away saves at once (`flush`). Options and the name
save the same way through `PATCH`. A load for the reel already open, as after a tag write, refreshes
the lists and keeps the edits.

**Padding** is the Before and After steppers in the timeline's header, the same `.stepper` as
Options' Title. Each step flushes the lines, then `PUT /api/reels/<id>/padding` pads every line
again on the server, and the reply's lines go into `DraftLines.commit` with the padding requests as
its `server` argument. Undo sets the padding back on the server, which pads the lines again, then
saves the lines from before, hand trims included. Steps run one at a time on one promise chain. The
header says "Padding applied to all lines; hand trims were replaced. Cmd+Z undoes." while the
timeline holds the lines the last step made. A rendered reel shows its padding with the steppers
off.

**The player** is `ReelPlayback` (`src/lib/reelplayer.svelte.ts`) on `ReelPlayer.svelte`. `t` is the
playhead on the render's clock: the title's frames, then each line's `partFrames` at 30 fps. So the
timeline's length is the rendered file's, to the frame, and `lineAt` and `reelTimeOf` convert
between the clock and a line's source time. Two `<video>` elements take turns on
`/media/proxy/<sourceId>`: the one on screen plays a line while the other waits on the next line's
first frame. Then:

- **The cut.** Each frame the playing deck presents (`requestVideoFrameCallback`) says when it
  reaches the screen, which tells when the line's out frame would. The waiting deck goes on screen
  in that display frame. A cut by `currentTime` alone showed the out frame about half the time,
  because `currentTime` read a display frame behind the compositor.
- **The start.** A video's frames start moving about 60 ms after `play()` in Chrome, which held the
  first frame of every line that long. The player learns that lag from each start's first moving
  frame and starts the waiting deck that much early.
- **The title** is drawn from `titleLayout`, the render's own layout numbers, as an SVG over line
  1's first frame. It fades in from black only while playing, so a paused stage at 0 shows the name.
- **The song** plays on an `<audio>` in `ReelPlayer.svelte`, which `SongFollower` drives from `t` to
  where the render puts the song. It is silent before `music_start_s`, then plays from the song's
  start and loops. It plays at `music_gain`, and the decks play at `original_gain` (1 with no song,
  muted under Audio None). `ReelPlayback.moving` is true from a deck's first moving frame, or the
  title's first tick, until a pause or seek. The song plays only while it is true, and only once `t`
  has run 30 ms, since a deck's `currentTime` creeps for about 80 ms as it starts (5, 0, 11, 0, 0,
  12 ms steps). The song is put a learned lead ahead (about 45 ms), because Chrome's audio takes
  that long to move after `play()` or a seek. It is moved again only when 8 readings average more
  than 30 ms off. The follower loops the song itself, since Chrome's `loop` stalls at the seam like
  a seek and fell 88 ms behind. Playing the highlight stops the ▶ audition under Music, and the
  audition pauses the highlight. Liam asked on 2026-12-19 to hear the song against the clips.

`scripts/verify-timeline-joins.mjs` measures every join. It records each frame both decks present
and when each goes on screen. Then it reports the last frame of the line ending, any frame past its
out frame on screen, and how far the next line's first moving frame came from a perfect cut. It
reads frames from `mediaTime`, because reading barcodes off the picture in each callback delayed
the player's own animation frames. On 2026-12-16, headless and muted, a 13-line reel of Liam's
June 16, 2024 footage at 29.97 fps ended every line on its last frame with none past it, and over
two runs started the next within −0.5 to +1.5 frames of a perfect cut, with a median of +0.5
frames (16.6 ms). The barcode test reel at 60 fps was within 0
to 1 frame. Measure in a real window to see the cuts with sound.

The script picks a line's frames by its deck and frame numbers, with a start time but no end. Lines
alternate decks, so a later line on the same deck whose frames overlap in number counts as the
earlier line, and the joins around it fail. On 2026-12-19 a reel of both barcode chapters failed
the same 4 checks before and after a change, and a reel of its lines from one chapter passed every
check. Measure a reel whose lines come from one file, or whose frame ranges don't overlap.

`scripts/verify-preview-music.mjs` measures the song against the clips. Every animation frame it
turns the on-screen deck's `currentTime` and the song's into reel time, then plays from 0, pauses,
seeks three times on the scrub lane, and scrubs, all while playing. A frame counts when both clocks
ran at 40% speed or more. It fails past 50 ms and prints the worst over the start-up frames it left
out. The reel's lines must come from one file without overlapping, so the deck's time names its
line. On 2026-12-19, headless and unmuted, on test-footage drafts with a 7.5 s click track at +3 s
and −5 s, four runs passed every step. The medians were −10 to +11 ms, and the worst frame was
44.8 ms, each the first frame after a start. The picture itself is late after the title: line 1's
second frame showed 25 to 30 ms after a perfect cut (`verify-timeline-joins.mjs`).

**The strip** is `ReelTimeline.svelte`, two lanes on one track that scrolls sideways, or three with
a song. `stripSegments` lays out the title and then each line, as wide as its length but no
narrower than 44 px, and every lane shares that layout. A drag keeps the scale it started with, so
the strip doesn't rescale under the pointer. The playhead crosses every lane.

- **The scrub lane** (`data-scrub`, 48 px) is on top. It holds the ruler, a faint tint on every
  other segment so the lanes read as one timeline, the playhead's triangle, and a marker with the
  time under a hovering pointer. A press or drag anywhere in it scrubs, over a line's column too.
  Liam asked on 2026-12-19 for scrubbing to be the strip's main job, because the blocks filled the
  old 72 px strip and a press almost always landed on one.
- **The lines lane** (36 px) holds a faint title block and the line blocks, with their thumbnail,
  name, length, and zoom and offline badges.
- **The music lane** (`data-music`, 20 px) is at the bottom while the draft has a song. Its height
  comes out of the scrub lane, which is 32 px then, so the strip still ends above the fold: 897 of
  900 px at 1440x900 and 767 of 768 at 1024x768. A 22 px lane under a 48 px scrub lane ended 15
  to 17 px below. Each play of the song is a bar (`musicSpan`, `data-song-bar` with the play's
  number). The first names the song and says "at 0:03.0", or "from 0:12.0 in" with a ◂ when the
  song began before the reel, and the loops are fainter. A press on any bar is a `song` drag,
  which slides the song's start with the reel time under the pointer, carried past either end of
  the strip at its scale. The start is held to [−song length, reel length) (`clampMusicStart`) and
  snapped to 0 and each line's start within 6 px (`snapMusicStart`), unless Alt is down. The page
  records each drag as one undo step (`slideSong`), and the options save it. A click selects the
  bar. A line selected unselects it. On a rendered reel the lane is read-only, and a press scrubs.
  Liam asked on 2026-12-19 to slide the song as a track, to line a beat up with a cut.

The ruler is `rulerTicks` in `src/lib/ruler.ts`. Its interval is one of the editor ruler's steps,
the finest that keeps ticks 72 px apart where the strip packs the most seconds into a pixel
(`rulerStep`). The strip draws a short line wider than its length, so an interval taken from the
average would crowd the labels over long lines. Each tick sits at `xOfTime` of its moment, and the
strip leaves off a tick whose label can't fit before its end.

One `Drag` union says what the pointer is doing: `press`, `move` (reorder, with the other blocks
sliding to open a gap), `trim` (the selected block's edges, through `trimLine`, with the player
showing the frame under the handle by `show`), `scrub` (a press in the scrub lane, or off a block in
the lines or music lane), or `song` (the song's bar, above). A click on a line selects it and seeks
there. A draft with no lines shows only its hint, across the lanes. The selected line's panel,
`LinePanel.svelte`, has its ends as timecodes with −0.5 s, −1 f, +1 f, and +0.5 s, the ‹ › moves,
Reset to clip, Remove, Open video, and its clip's tags.

**Offline lines.** A render cuts from the originals, so a draft with a line whose video is offline
(see The Videos page) can't render. Its block shows an "offline" badge, Render is off, and a note
under it lists the files to put back, each once in line order (`offlineFiles`, `offlineNote` in
`src/lib/reels.ts`), beside a Rescan button that posts `/?/rescan`. The player still plays the
proxies. A reel that has rendered plays its own file, so its timeline shows no badge.

**Selection.** `DraftLines.selection` is a `Selection`, which holds the selected clip ids and the
anchor a Shift+click ranges from. A click selects one line, Shift+click the run from the anchor in
timeline order, and Cmd+click toggles one and makes it the anchor (`pickLine`). Cmd+A selects every
line and Esc clears them. `selected` is the first selected line in timeline order, and `count` is
how many there are. Both are `$derived`, so an effect on `selected` doesn't rerun on every line
edit. An edit that takes lines away prunes the selection (`keepSelected`). With more than one
selected, the panel shows the first line's ends, the count, and Remove for all of them
(`removeSelected`), and the strip shows no trim edges. Trims, nudges, `[` and `]`, and tags act on
one line. Liam asked on 2026-12-18 to copy a crop onto a long run of clips.

**Keys** work while the timeline or its panel has focus: Space plays, the arrows step a frame (with
Shift, a second) or, with the song's bar selected, nudge the song 0.1 s (with Shift, 1 s) as one
undo step each, `[` and `]` set the selected line's ends to the playhead when the playhead is in it,
Delete removes the selected lines, Esc stops framing or else deselects the song or the lines, and
Cmd+Z and Cmd+Shift+Z step the undo history. Cmd+A, Cmd+C, and Cmd+V select every line, copy the
panel's line's framing, and paste it on the selected lines (`commandKeys`). A Cmd key whose `when`
is false stays with the browser. While framing, + and − zoom the rect, from anywhere outside a text
field. A rendered reel takes Space, the arrows, and Esc. With one line selected and no name field
open, an action key starts tagging its clip through `TagFlow`, as in the editor, and the tag writes
join the same undo history. When a tag step ends, focus goes back to the strip. Liam asked on
2026-12-16 for tagging on the timeline.

## Framing a line

A line can show part of its source's frame, scaled up to fill the reel. Liam asked on 2026-12-16
to zoom in on the scoreboard, and to try framings and see what works. On 2026-12-18 he asked for
each clip to hold its crop, with a line starting from it. So `clips.crop` is the default and
`reel_clips.crop` is the line's own. A fill copies the clip's (`clipLine`), and from then on the
line keeps its own, so one clip can be framed differently in two reels. Reset to clip takes the
clip's again.

**The shape.** `Crop` in `src/lib/crop.ts` is `{ start, end }`, two `Rect`s `{ x, y, w, h }` in
fractions of the 16:9 frame. With `end` null the line holds `start`. With `end` set the rect moves
linearly from `start` at the line's in point to `end` at its out point, so frame n of a part shows
`rectAt(crop, n / partFrames)`. A rect is 16:9, so `h` equals `w`, and its zoom is `1 / w`, from 1
to 4. `fitRect` keeps a rect inside the frame and rounds it to four decimals. The frame is the
source itself for 16:9 footage, which all of Liam's is. Footage of another shape is padded to 16:9
at its own resolution first (`frameSize`), which is what the player's `object-fit: contain` shows.

**The render** cuts the rect out of the source at the source's own resolution, then scales it to
1080p, so a 2x zoom on 4K footage keeps all 1080 of its rows. `cropFilter` writes the filters. A
hold is `crop` on whole even pixels, and a move is `perspective` evaluated per frame (see Why the
parts look like this, under Reels). `effectiveHeight` is how many source rows the rect covers. The
readout turns amber and says "soft" under 720 rows, where the reel scales the picture up more than
1.5 times. On 1080p footage that is any zoom past 1.5x.

**The player** shows the same rect as a CSS transform on each `<video>`. `cssTransform` scales the
rect up to the stage from its top left corner. `ReelPlayback.shown` holds the line and source time
each deck is on, kept current every frame while it plays, so each deck wears its own line's crop
and a cut into a cropped line shows its crop from the first frame. The page reads crops from
`DraftLines.lines` (`cropOf`), not `settled`, so a drag shows on the stage at once. The player
plays the 720p proxy, so a zoom looks softer there than in the reel.

**Framing** happens on the stage. `CropOverlay.svelte` draws the rect over the full frame and
darkens the rest. Dragging inside moves the rect (`moveRect`), and a corner resizes it with the
opposite corner fixed (`resizeRect`). The wheel and the + and − keys zoom it in 0.1x steps around
its center, and a double-click centers it on that point. The page's `editing` is the end being
framed, `'start'` or `'end'`, or null to show the result. The overlay shows only while `editing` is
set, the player is paused, and the playhead is in the selected line. Playing, Done, Esc, or another
line sets it back to null. A drag or a burst of scrolls shows through `DraftLines.preview` and
records one undo step when it ends.

`FramingControls.svelte`, beside the player, holds Full frame and Zoom with the 1.5x, 2x, and 3x
presets, Hold and Move, Start and End (each seeks to its end), Copy start to end, Swap, Copy
framing, Paste framing, and Apply to all lines. It gets the crop and reports changes through
`onset`, so the editor uses it for a clip. It sits beside the player rather than in the line panel,
because at 1440x900 the panel starts below the stage, out of view. With several lines selected it
offers Paste framing alone. Timeline blocks show `cropBadge`, such as "2×" or "1.5→2×". Liam asked
on 2026-12-18 to remove the Scoreboard preset (see Library and footage).

**Copy and paste.** Copy framing (or Cmd+C) puts the line's crop, or null for the full frame, in
`framingClipboard` (`src/lib/framing.svelte.ts`), which lasts as long as the window. On Highlights,
Paste framing (or Cmd+V) puts it on every selected line (`frameSelected`), and Apply to all lines
puts the panel's line's crop on every line (`frameAll`). Each is one `DraftLines.set`, so one undo
step and one `PUT lines`. A pasted move keeps its rects, since `rectAt` runs from each line's in to
its out. In the editor, Paste framing sets the selected clip's crop. The clipboard is a module
singleton, so it survives Open video and Back, and a reload empties it.

**Framing a clip** happens in the editor's clip box, under the tags, with the same `FramingControls`
and `CropOverlay`. There `collapsible` folds it to one row, "Framing · Full frame" or "Framing · 2×
hold" (`cropSummary`), with Zoom and the 1.5x, 2x, and 3x presets, which work from the folded row.
The row's chevron opens the rest, and it stays open while an end is framed, so Zoom opens it and
Esc or Done folds it again. Each change saves the clip with `PATCH /api/clips/<id>` and `{ crop }`, which
`readCrop` checks with `parseCrop`, and is one entry in the editor's history. A drag or a burst of
scrolls shows through `shownCrop` and saves once, when it ends. The editor's `Framing` is `off`,
`frame` (an end, over the full frame), or `result`. It starts off, so scrubbing and marking show the
full frame, and a change to the marks or the focus, or Esc, turns it off again. Framing an end
pauses and, for a move, seeks to the clip's in or its last frame, so a clip's move runs from its in
to its out, where a line's runs over its padded span. Playing or Done shows the result. The editor's
stage isn't 16:9 and its `<video>` letterboxes the picture, so `letterbox` finds the 16:9 frame in
the stage, the overlay sits on that box, and the result is `boxTransform` on the video with a
`.mask` covering what spills past the box. The transform reads `Player.shown` and applies only while
the frame on screen is in the clip. The clip list's rows and the Clips page's cards show
`cropBadge`. Exports from the editor stay full frame.

**Zoom defaults.** Liam asked on 2026-12-19 to save a "crop 1.5x here" for each video. A GoPro file
is one fixed angle, so the useful 1.5x rect is the same for every clip in it. `sources.zoom_defaults`
holds a `ZoomDefaults` (`src/lib/zoomDefaults.ts`), JSON `{ "1.5": Rect, "2": Rect, "3": Rect }` in
any subset, or null. `FramingControls` takes the video's `defaults` and an `onsave` callback. A
preset with a saved rect puts that rect on the end being framed, and a preset without one zooms the
framed rect around its center. Zoom on a full-frame clip or line starts at the saved 1.5x, or
centered when there is none. A saved preset shows a dot and has `data-saved`. With a crop on, the
opened controls offer Set as this video's N×. N is the preset within 0.1 of the framed rect's zoom
as the readout rounds it (`presetOf`), so a rect the readout calls 1.4× saves as 1.5×. At any other
zoom, Set is hidden. A saved level shows "Saved as this video's N×" and Clear instead.
`PUT /api/videos/<id>/zoom-defaults` with `{ zoom, rect }` saves the rect, or clears the level when
`rect` is null. `parseZoomDefault` refuses any rect that `parseRect` refuses, and any rect not
within 0.1 of its level. The editor saves to the selected clip's video, Highlights saves to the
selected line's clip's video, and both then call `invalidateAll`. Nothing applies a default by
itself. A clip with no crop stays full frame until Liam presses a preset or Zoom. Defaults are per
file, so each chapter of a GoPro recording keeps its own. The editor's folded row has no room for
Set at 320 px, so Set and Clear sit in the opened controls only. On 2026-12-19 in Chrome, on the
test footage, three clips of one video and a line from it on Highlights each pressed 1.5× and held
the identical rect, and a video with no default zoomed as before.

`scripts/verify-reel-crop.mjs` cuts the rect each sampled frame should show out of the source a
second way, with `crop` and `scale`, and measures PSNR on luma against the reel's frame and against
a rect 4% off. It compares luma because the parts are tagged BT.709 and the reference isn't, and
converting each to RGB with its own matrix cost 20 dB on testsrc2's colours. A move's reference is
cut from the source scaled up 4x, to the nearest quarter pixel. On 2026-12-18 the generated reel
matched at 59 to 63 dB on the hold and 36 to 44 dB on the move, against 11 to 22 dB for the rect
4% off. With the app's ffmpeg 9.1 it matched at 48 to 50 dB on the hold and 35 to 42 dB on the move.
On both versions each sampled move frame matched its own rect by 6 dB or more over the rect one
frame before or after, so `perspective` counts `on` the same way in both. The hold scores lower on
9.1 because of how 9.1 treats the reel's colour options (see Known traps). A reel the app rendered
from Liam's footage matched at 47 dB (a 3x hold on the scoreboard) and 34 to 41 dB (a move to 2x).
A move matches lowest at its far end, where `perspective` and `scale` interpolate a fraction of a
pixel apart at 2x and up. The title's red box read (101, 8, 0) with 97 expected, and on Liam's
footage each channel of the title was 0.35 to 0.37 of line 1's first frame. Paused in the
Highlights player, the stage matched the rendered frame at 22 to 26 dB, against 11 to 18 dB for the
rect 4% off. It matches no closer because the stage scales up the 720p proxy where the render scales
up the source. In the editor on 2026-12-18, a paused 1.6x result matched the rect cut out of a
full-frame shot of the same frame and scaled up at 24.3 dB, against 8.4 dB for the rect 4% off.

## The editor and frame math

`Player` keeps `frame`, the integer playhead the user moves, and `shown`, the frame on screen
from `requestVideoFrameCallback`. Every input moves `frame` at once. The video follows with at
most one seek in flight, always to the newest target. Seeks go to the middle of a frame
(`seekTime`), so the decoder never lands on a neighbour.

- 1x plays natively, with sound. Shuttle at 2x to 8x, forward or back, seeks every display
  frame. In Chrome that showed 59 to 60 pictures a second, where `playbackRate` showed 30 to 45.
- A selected clip loops (`Player.loopRange`), and the wrap has to seek before Chrome picks the
  out frame, about a display frame before that frame reaches the screen. Each frame callback
  gives `expectedDisplayTime`, so `#outAt` is when the out frame would show, and the
  `requestAnimationFrame` tick in `#wrap` seeks back 1.5 to 2.5 display frames before it. Chrome
  picks frames off the main thread, and the callback for the clip's last frame came a display
  frame late or not at all. Seeking from that callback let the out frame reach the screen in 14 to
  30 of 30 loops of the 60 fps test footage, and the old wrap, which waited for `frame` to reach
  the last frame, in 11 to 26. With `#outAt`, on 2026-12-18 `scripts/verify-loop.mjs` saw no out
  frame in 30 loops, three runs each in the editor and on a Clips card, and one run of each on a
  cut of Liam's 29.97 fps footage, and every loop ended on the clip's last frame. Count frames
  with that script, which reads Chrome's trace. Frame callbacks missed up to a fifth of the
  frames on screen and saw the out frame in 0 to 5 of 30 loops where the trace saw 11 to 26.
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

- The pointer only scrubs and selects. Bands are `pointer-events: none`, so a drag that starts over
  one still scrubs. Only the bottom bar and the number tab (`[data-clip]`) select a clip. The hover
  tooltip comes from the pointer's x against the bands, which adds no listeners.
- Bands and the I and O handles are display only. A drag that starts on a handle scrubs the
  playhead. Marks are set with I, O, [ and ], and a clip's span changes only through E and Update
  clip. Liam asked on 2026-12-19 to remove the band edge grips and the handle drags.
- A 5 s clip on a 22-minute file is about 4 px wide. The number tab shows when the next band
  starts at least a tab away. The I and O flags turn outward when the range is narrower than both.
- The status line in the clip panel describes the tag step, the edit, the marks, or the selected
  clip, unless `say()` posted a message while the marks, the focus, and the tag step were the same
  objects. Each is `$state.raw` and every change replaces it, so any change clears the message.

## Selecting, editing, and tagging

`Editor.svelte` keeps the clip it acts on in `focus`: `none`, `selected`, or `editing`. Its clip
panel lists only the open video's clips.

- Selecting a clip on its row, its ▶, its band, or by `?clip=` plays it in a loop (`loop`, which
  calls `Player.loopRange`). The wrap seeks back in time for the out frame never to show (see The
  editor and frame math). K pauses the loop and plays it again from the current frame. A playhead drag
  stays inside the clip (`Player.scrubTo` clamps). One effect stops the loop and pauses, leaving the
  playhead where it is, once the clip is no longer the selected one: Esc, Enter, Done · Esc, a
  timeline click outside its band, another clip, E, a new clip saved, or a delete. The same effect
  moves the loop's ends when the clip is resized. J and L shuttle out of the loop and keep the clip selected.
- A clip you save becomes the selected clip, without a loop. I and O always mark a new
  clip, and Enter saves a new clip. Liam asked for this on 2026-12-12, after I and O on a selected
  clip changed that clip.
- Enter, in order: with the marks a range it saves (a new clip, or the edited clip's span); else
  with a clip `selected` it is Done · Esc (`deselect`, which cancels a pending tag); else it asks
  for marks. Liam asked for this on 2026-12-12. Enter in the name field belongs to the tag flow.
- E, or Edit in the clip box, makes the selected clip `editing` and loads its span into the marks.
  Enter updates it and the button reads Update clip. Esc goes back to `selected` and clears the marks.
- Shift+I and Shift+O move the playhead to the in and out marks, or with no marks, to the selected
  clip's in and out frames (`goTo`).
- The selected clip is the tag target.

The tag flow is `TagFlow` in `src/lib/tagflow.svelte.ts`, which the Highlights timeline uses too,
on `TagChips.svelte` and `TagPalette.svelte`. Its steps come from `tagInput` in `src/lib/tags.ts`,
a reducer over `TagStep`: `idle`, `player` (a
pending tag waits for its player), and `scorer`. An action opens a pending tag and writes nothing.
The tag is written when it gets a player, or none (Enter on an empty name field). `cancel` (Esc)
writes nothing. An assist that gets a player goes on to `scorer`, where a pending Score tag waits
for the scorer, so A, passer, scorer writes two tags and the clip reads "Dan → Aaron". In
`scorer`, no player and `cancel` both skip the Score and keep the lone assist, and an action starts
that action instead. `scoreFlow` finds the Assist and Score actions by label, so renaming either one
turns the scorer step off. When the selected clip changes, `cancelTag` drops a pending tag.

Liam asked on 2026-12-13 to type names instead of pressing digits, and on 2026-12-16 to drop the
digits. A digit in the name field is a typed character. While the step is `player` or
`scorer`, the clip box shows a name field (`fieldKey` handles its keys), labeled with the action or
"Scorer", and under it up to six players from `rankPlayers(query, players, recent)`. `recent` is
`recentPlayerIds`, the players by their newest tag id. Tag ids only grow. A redo restores a tag
with its old id, so it keeps its place in time. `rankPlayers` puts names that start with the typed
text first, then names with a later word that starts with it, then names that hold it, each group in
recency order and then by name.

- Letters go to the field. The window's `onkeydown` returns for any text field, so K, J, L, I, O,
  and the arrows never reach the transport while the field has focus.
- With text typed, the first match is highlighted. Enter or Space picks the highlighted player, and
  the arrows move the highlight. With nothing typed, nothing is highlighted until an arrow is
  pressed. Enter with nothing highlighted is no player, and Space types nothing.
- When nothing matches, the row offers Add, Enter adds the player (`addPlayer`) and tags them, and
  Space types a space, for a full name.
- Esc in the field cancels the step and the field closes. The next Esc reaches the window and
  deselects. The field also cancels the step on blur, unless the window itself lost focus
  (`document.hasFocus()`), so a click on the video or the timeline cancels it.

`feed` moves `tagStep` at once and queues only the write on one promise chain, so the next key
already sees the next step: "b r" typed while an assist saves lands in the Scorer field, and an
action key pressed while a score saves opens a new field rather than typing into the old one. A
failed write puts back the step it came from, and the writes queued behind it are dropped
(`failures`), because each one assumed the write before it worked.

The clip panel is the clip list and, under it, the clip box (`.focus`). The list scrolls on its own.
Each row is the clip's number and title, its zoom badge when it has a crop, then a chip per tag (or
Untagged) with its in time and length at the right. The box stays in place and holds the selected
clip's title, tags (each with ×), Edit, Done, and Framing (see Framing a line), then a divider, the
status line, and the palette. With no clip selected it holds the status line and the palette alone.
Liam asked on 2026-12-16 for the box to stand apart from the list, so it is a sheet across the
panel: `--raised`, a top border in the selection color, and a shadow up over the list. Its
`clip-path` cuts the shadow's sides, which otherwise darkened the player column's right edge. While
a clip is selected the list's other rows dim to 55%, and they stay clickable. The selected row stays
bright, so the row and the sheet pair up.

Liam asked on 2026-12-12 for the selected clip's controls to stay in view while the list scrolls.
The box sits under the list rather than above it, so the list starts right under its heading and the
palette lines up with the timeline and the key legend. At 1440x900 a 7-clip video's rows all fit
above it with no clip selected. Framing made the box taller on 2026-12-18, and three rows showed
above it with a tagged clip selected. Folded Framing is one row, so on 2026-12-18 five of seven
rows showed with a tagged, unframed clip selected, on a video tagged like Liam's `GX010092.MP4`
(two rows with two chips) and his 8 actions. All seven would need the box 106 px shorter again.
Selecting a clip scrolls its row into view with
`block: 'nearest'`, so clicking a row that shows leaves the list where it is. The palette's buttons
feed the same inputs as the keys. They prevent default on mousedown, so they never take focus.
Space and Enter keep working after a click, and a click on a suggestion or an action leaves the
name field focused.

Nothing in the player column (the video, the readout, the timeline, the key legend) may change size
or place. The key legend (`.keys`) is 132 px tall, the height the status line and palette had
under the timeline before they moved, so the video kept its size. Liam asked on 2026-12-12 for the
player and scrubber to stay exactly as they are. Check any editor change with a pixel comparison
(Verify a change).

`wrote(clipId)` runs after every write that works, undo and redo steps with server requests
included, and shows "✓ Saved" on the status line and the clip's row for two seconds. `failed()`
clears it and says "Not saved: <reason>".

## Sessions and facts

A session is one night's videos. `sessionDate` gives a recording's day, which is its local date by
the camera's clock, with the hours before 4 am counted toward the day before. A new video joins the
session of the nearest video recorded on the same day, so a session whose date Liam corrected keeps
that day's later videos. With none, it joins the first session dated that day, or a new one
(`sessionFor` in `src/lib/server/sessions.ts`). Call `dropEmptySessions` after anything moves or
deletes videos.

The app trusts the camera and lets Liam fix the session afterward. On the session page he edits
the name in place (`renameSession`), the date, gym, and notes in the Details card (`save`), and
moves a video to another session or a new one on the same date (`moveSource`), for a second run on
one day. The date and gym save on change, and the notes on Enter or Save. "Saved" shows for two
seconds. The card's `enhance` callback skips `applyAction` on success (see Known traps). A
session's `name` is null until he types one, and `sessionName` shows the date written out,
"Thursday, July 9, 2026", so an unnamed session follows its date. Typing an empty name, or the date
written out, stores null again (`typedName`).

`sessionOverview` in `src/lib/server/queries.ts` loads every session (or one) with its gym, videos
and sprites, clips, and tags, and `groupSessions` in `src/lib/facts.ts` turns those rows into the
Videos page's shape: sessions newest first, videos in recording order, each clip with its number,
name, title, and chips, and facts for each video. A session's facts are the sum of its videos'
(`sumFacts`): clips, untagged clips, marked seconds, tags per player and per action (most first),
and how many videos are ready, queued, encoding, failed, or missing.

## Importing

Files dropped on the window, or picked with Choose videos, go through `Importer` in
`src/lib/import.svelte.ts`:

1. `POST /api/import/check` with every file's name and size returns `checkUploads`: which to copy,
   which clipper already has (same name and size as a source, or as a file in `raw/`), which it
   refuses (not `.mp4` or `.mov`, empty, or a different file with a name `raw/` has), and whether
   they all fit with 1 GB spare on the library's disk. A file name is a video's key, so a different
   file with a name the library has, whatever the case, is refused.
2. Each file is sent alone, in order, to `POST /api/import?name=&size=`, with the file as the
   body. It goes to the session `sessionFor` picks.
3. The route checks again, streams the body to a hidden `.<name>.<uuid>.part` in `raw/`, checks
   the byte count, and links the part to its real name, which fails rather than replace a file.
   Then `importCopied` probes it, adds `raw/` back to the footage folders if it was removed, inserts
   the source, and starts the queue. A file ffprobe can't read is deleted and the error says what
   ffprobe said.

A file with the name and size of a source whose file is not at its path is copied, not skipped, and
`importCopied` reattaches that source to the copy the way a scan does (see Data shape).

A scan reads each footage folder's subfolders too, so a file name can turn up twice in one folder.
A scan skips a file with a name the library already has, without probing it, and the Videos page
shows "Skipped <name>: another video with this name is already in the library, at <path>". A file
with the name of a source whose file is gone reattaches that source instead (see Data shape).

Progress comes from `XMLHttpRequest`'s upload events, since `fetch` has none. On this Mac a 1.42 GB
file took about 2.1 s through Chrome and 1.1 s through curl with no encode running.

## The Videos page

The Videos page (`src/routes/+page.svelte`) is a folder view, one table grouped by session, newest
first. Each session's header row is its date in large type (`dateName`), its gym when it has one,
its typed name when it has one, its video and clip counts, Clips, and Highlights. The date links to the
session's page. The list scrolls sideways when its rows are wider than it, as at 1024 wide, and a
header spans the whole table. So a header is no wider than the list's visible width (`100cqw`, with
`.list` as the container) and sticks to its left edge, and its count and buttons wrap under the
title as one group. Before 2026-12-18 the buttons sat past the right edge at 1024 and 1100. A session's rows share one of five tints, `--day-0` to `--day-4` in `src/app.css`,
picked by the session's place in date order (`sessionTints`). A tint keyed on the date alone put
all three of Liam's sessions on one color, because their dates were multiples of five days apart.

A session's rows collapse under its header. The page keeps the collapsed session ids in the
browser's `localStorage` under `clipper:collapsed-sessions`, read once the page mounts, so a reload
keeps them collapsed. ↑ and ↓ move through the videos that show, and Enter or a double-click opens
one. The panel on the right shows the selected video and lists its clips, each a link to the editor
at that clip, then "Browse all clips from this video" (`/clips?video=<id>`). The page has no filters
and no sort. Liam asked for a simpler page on 2026-12-12, and the Clips page filters clips.

A video whose file is gone is offline. `videoState` gives `offline`, and the video still plays from
its proxy (`playable`). Its row here and on the session page is at 45% opacity with its thumbnail,
the proxy column reads "not on this disk" in `--ink-soft` with `OFFLINE_HINT` as its title, and the
row still opens the editor. The editor shows a line above the player saying that the original isn't
on this disk. Red is for a failed encode and for `removed`, which reads "missing" and means Liam took
the folder or file out of Footage on purpose. Liam asked on 2026-12-18 to see which videos he has
deleted the originals of.

## The Clips page

`/clips` (`src/routes/clips/`) shows every clip in the library as a card. Liam asked on 2026-12-16
for a place to browse and filter clips and watch them without opening the editor. The load is
`clipCards`, every clip with its title, tags (player ids and action keys), video, session date,
span, crop, sprite, and video state, and the chips' sessions, players, and actions from `known`. The
page filters and sorts on the client.

- **Filter.** The chips are Highlights' (Session, Player, Play type) and match by the same rule:
  `filterClips` calls `matchClips`, so a clip stays when one of its tags has a chosen player and a
  chosen action. A video filter (`video`) shows as its own chip. Find a clip matches every typed
  word, whatever the case, against the clip's one-line name, its players' full names, and its
  action labels. A chip's count is what the page would show with that chip alone picked in its
  group and the rest of the filter as it is (`chipCount`).
- **URL.** `?session=&player=&action=&video=` (each repeatable), `&q=&sort=` carry the filter, so a
  filter can be linked. The page keeps the filter in its own state and writes the address with
  `replaceState` on each change. After a navigation it reads `location.search`, not `page.url`
  (see Known traps). The Videos page's session headers, its side panel, and the Players page link
  here with `clipsUrl`.
- **Sorts.** Newest is the latest session first, each session's clips last first. Oldest is the
  reverse. Longest and shortest order by span, newest first among equal spans.
- **Create highlight** links to `/highlights` with the picked sessions, players, and actions
  (`highlightsUrl`). The video, the text, and the sort stay behind. With no chip picked it reads
  "Create highlight from all clips".
- **Cards.** The thumbnail is the sprite tile at the in point, drawn by `fluidTile` so it fills the
  card at any width. A clip with a crop shows `cropBadge` in its corner. Hovering scrubs the tile
  across the clip's span. A click plays the clip in the
  card with a `<video>` on the proxy (`#t=<in>`) driven by the editor's `Player`, which loops the
  span the way the editor loops a selected clip. One card plays at a time, and a card the filter
  hides stops. The grid is `repeat(auto-fill, minmax(280px, 1fr))`, 4 across at 1440 and 3 at 1024.
  A card whose video is offline is at 45% opacity until it plays, says "original offline", and still
  plays from the proxy.
- **Keys.** `/` focuses Find a clip, and Esc there clears it, then leaves it. Arrows move focus
  between the cards' thumbnail buttons, so Enter and Space play and stop the focused card natively.
  Up and Down stay put at the grid's edge, except that Down onto a shorter last row lands on its last
  card. E opens the focused clip in the editor, and Esc elsewhere stops the playing card.

A card loops with the editor's `Player`, so the two wrap the same way. On 2026-12-16 the 60 fps
test footage showed the out frame in both, from `Player`'s wrap. See The editor and frame math
for the fix and its numbers.

## Clip links

Every clip shown outside the editor (the Videos page's panel, the Highlights list, a session's clip
list, a Clips page card) links to `videoUrl(fileName, clipId)`, `/videos/<file>?clip=<id>`, which opens the editor with
that clip selected and looping. Where the page shows the video's file name, the name is that link,
styled by `.file-link` in `src/app.css`. The editor's clip list shows only the open video's clips,
and `select` opens another video's editor for a clip that isn't in it.

## Fields

Every input and select carries `.field` from `src/app.css`, filled and rounded after lift's inputs:
36 px tall, `--raised`, a `--line` border that turns `--line-strong` on hover, and an `--accent`
border with a 3 px `--accent-soft` ring on focus. `select.field` draws its own chevron, and a date
field is mono with a dark picker. `.field.small` is 28 px, for inline uses like a video's move
select on the session page. A caption above a control is a `.label` span, or a `label.stack` around
the control, in 11 px uppercase `--ink-soft`. Liam asked on 2026-12-16 for the session page's
controls to look like lift's.

## Deleting a video

Delete, on a table row or as Delete video in the editor's header, asks with the file name and the
clip count (`deleteQuestion`). `deleteVideo` in `src/lib/server/videos.ts` then works in this
order:

1. It moves the file to the Trash with `/usr/bin/trash`, which macOS 15 and later have, so Finder's
   Put Back works. Where `trash` is missing, it moves the file into `~/.Trash`. If the move fails,
   nothing is deleted. A missing file is skipped. `trash` on a symlink trashes the link, not its
   target.
2. It counts the lines its clips hold on drafts (`noteLostLines`), then deletes the source row.
   Foreign keys delete its clips and their tags, export rows, and reel lines. Exported clip files
   and rendered reels stay.
3. It deletes the session if no videos are left, stops a running proxy or export of the video
   (`stopVideoJobs`), and deletes its proxy and sprite.

## Settings

`/settings` shows the library folder with Change, Storage, the `raw/` folder with the rules for
keeping videos there, the `music/` folder with where yt-dlp lives, YouTube, the folders clipper
makes, and Updates. Storage is a table of what `raw/`, `proxy/`, `reels/`, `thumbs/`, and the rest
of the library take (`libraryBytes` in `src/lib/server/storage.ts`, apparent sizes, symlinks not
followed), the total, and the free space on the library's disk, in decimal GB (`formatGB`). Under it
are three sentences on deleting originals after rendering, how many videos are offline, and Rescan,
which posts `/?/rescan`. Liam asked for it on 2026-12-18, with 23 GB free and 16.6 GB in `raw/`.
Reveal in Finder posts `{ folder }` to `/api/reveal`, which opens only the library's own folders by
name. Updates shows the version in `package.json`, which the build bundles into the server, and
Check for updates (`?/updates`). See Releases under The Mac app.

## YouTube

Each Mac connects its own Google account. The user makes a Google Cloud project with the YouTube
Data API, an External consent screen in Testing with their accounts as test users, and an OAuth
client of type Desktop app, then pastes its ID and secret into Settings. Settings lists the steps.
`youtubeState` gives the section's state: `unavailable` (no settings file), `unconfigured`,
`configured`, or `connected` with the channel's title. That title is the only thing about the
account that reaches the browser. Never log or return the client secret or a token.

- **Connect** (`GET /api/youtube/connect`) keeps a PKCE verifier under a random state for 10 minutes
  (`startConnect`) and sends the browser to Google's sign-in, with the scopes `youtube.upload` and
  `youtube.readonly` and the redirect `http://127.0.0.1:<port>/api/youtube/callback`. A Desktop app
  client takes any loopback port, so nothing is registered. The callback trades the code with the
  verifier, reads the channel's title, saves the refresh token and title, and redirects to Settings.
- **Tokens.** Access tokens are refreshed on use and kept in memory. When Google refuses the refresh
  token (`invalid_grant`), `accessToken` removes it, so Settings offers Connect again. A consent
  screen in Testing gets refresh tokens that Google ends after 7 days.
- **Disconnect** (`POST /api/youtube/disconnect`) revokes the refresh token at Google and removes
  it. `PUT /api/youtube/client` saves a new client and drops any token, and `DELETE` forgets both.
- **Upload** (`POST /api/reels/<id>/youtube` with `{ title, description, privacy }`, checked by
  `parseUpload`) queues the reel in the upload lane. `GET` gives the dialog's defaults
  (`uploadDefaults`): the reel's name, its sessions and tagged players, and its last privacy.
  `uploadVideo` uses YouTube's resumable protocol in 8 MiB chunks. After a network error, a 5xx, or
  a 401 (with a fresh token), it asks the session how much arrived (`Content-Range: bytes */<size>`)
  and goes on from there, with backoff, up to 6 tries in a row. A 404 starts a new session once.
  Then the reel row gets `youtube_id`, `youtube_privacy` (what YouTube set), and
  `youtube_uploaded_at`. YouTube keeps an unverified project's uploads private, so the Highlights
  page says so when the privacy it got differs from the one asked for.
- **Quota.** A project gets 10,000 units a day, and an upload costs 1,600.

**The mock.** `src/lib/server/google-mock.ts` serves Google's endpoints at the paths `googleAt`
expects, and checks the client, the PKCE verifier, the redirect URI, bearer tokens, and each chunk's
`Content-Range`. It can make every upload private, keep half a chunk and answer 503, or deny the
sign-in. `google.test.ts` runs the protocol against it. To click through Connect and Upload on a dev
server, run `node --experimental-strip-types scripts/mock-google.mjs 5199 [--private] [--drop 1]`
and start the server with `CLIPPER_GOOGLE=http://127.0.0.1:5199` and a scratch
`CLIPPER_SETTINGS`. The client ID and secret it prints are the ones to save.
`GET http://127.0.0.1:5199/mock/videos` lists what arrived with each video's SHA-256.

## Songs from YouTube

Under Music on the Highlights page, a YouTube link and Download save the video's sound in `music/`
and pick it. `parseVideoUrl` takes youtube.com and music.youtube.com `watch`, `youtu.be`, and
`shorts` links, with or without the scheme, and hands yt-dlp only `https://www.youtube.com/watch?v=<id>`.
A video opened from a playlist is the video alone. A playlist is refused. Liam asked on 2026-12-16.

- **yt-dlp.** clipper doesn't bundle it. `ensureYtdlp` fetches `yt-dlp_macos` from the latest
  release on GitHub into `<library>/tools/yt-dlp` on the first download, checks it against the
  release's `SHA2-256SUMS`, and writes the tag to `tools/yt-dlp.version`. YouTube breaks old
  versions, so when a download fails in yt-dlp itself (`songFailure` says `ytdlp`), `downloadSong`
  installs the latest release if its tag differs and tries once more. A network error, a private
  or removed video, a sign-in wall, and YouTube's bot check aren't retried.
- **The run** (`ytdlpArgs`). `-f bestaudio[ext=m4a]/bestaudio/best -x --audio-format m4a`, so
  YouTube's AAC stream is kept as it is, with no second encode. yt-dlp works in a hidden
  `music/.youtube-<uuid>/` folder, which is deleted whatever happens, and moves the finished file
  into `music/` itself (`-P home:` and `-P temp:`) with `--no-overwrites`. It prints the title, the
  bytes so far, and the final path on lines clipper reads (`readLine`). `--ignore-config` keeps a
  user's own yt-dlp config out, and `--cache-dir` keeps its cache in `tools/`. `--ffmpeg-location`
  names clipper's ffmpeg when `FFMPEG` is a path, and yt-dlp finds ffprobe beside it.
- **JavaScript runtime.** yt-dlp gets `--js-runtimes node:<process.execPath>`, the Node that runs
  clipper, to solve YouTube's challenges. In the Mac app that is Electron's own binary, so the
  child gets `ELECTRON_RUN_AS_NODE=1`. On 2026-12-18, without a runtime yt-dlp fell back to
  YouTube's visionOS client and got a 403 on 2 of 5 downloads of the same video. With Node 22.14,
  and with Electron 45 run as Node (24.23), it used the TV client and 5 of 5 worked. yt-dlp needs
  Node 22 or later. Don't turn off Electron's RunAsNode fuse.
- **Names.** The template is `%(title)s.%(ext)s` with yt-dlp's default sanitizing, which keeps the
  title and swaps the characters a file name can't hold for look-alikes, so "At Night: Live"
  becomes `At Night： Live.m4a`. `--restrict-filenames` turns a title with no Latin letters into
  `_`, so every such song would share one name.
- **Already there.** yt-dlp skips the download when `music/` already has the file the title names,
  and still prints its path, so the song is picked. `downloadSong` says `existed` when the song was
  in the folder before it started.

`ytdlp.test.ts` checks the links, the arguments, the failures, and the status line.
`server/ytdlp.test.ts` serves a release from a local server with shell scripts standing in for
yt-dlp, and checks the install and its checksum, the update, the retry, and the existing song.

**In the Mac app.** On 2026-12-18, `verify-app.mjs --song` ran the app copied out of the universal
dmg with Finder's `PATH`, which has no ffmpeg or Node. Download fetched yt-dlp 2026.12.12 and
saved a 77 s CC BY song, so yt-dlp ran the bundled ffmpeg and the app as Node. A reel with the song
rendered, and its sound less the clips' at the original gain correlated 1.0000 with the song.
`tools/yt-dlp` carried `com.apple.provenance` and no `com.apple.quarantine`. Apple's
`LSFileQuarantineEnabled` key makes an app quarantine the files it writes, and clipper's
Info.plist doesn't set it. That app wasn't itself quarantined. An app that a browser downloaded
and Open Anyway approved hasn't been tried.

## Undo

Cmd+Z and Cmd+Shift+Z (or Ctrl) step through `history` in `Editor.svelte`, built on
`src/lib/undo.ts`. In a text field the keys stay with the browser. The history lives in the
`Editor` component, which is keyed on the source, so a reload or another file starts it empty.

- `commit(label, views, server)` records an action. `views` is the editor state (`marks` and
  `focus`) before and after it. `server` holds the requests that reverse and
  replay its writes. Mark changes carry only views, and tag changes carry only requests.
- Every editor action that writes to the server must call `commit`. Otherwise undo skips it, and
  older entries can fail against rows they don't expect.
- Restores keep ids, because entries refer to clips, tags, and players by id. `POST /api/clips`
  takes an optional `id`, `note`, and `tags` (each with `id`, `actionId`, `points`, `playerId`).
  `POST /api/clips/<id>/tags` takes `actionId` and an optional `id`, `points`, and `playerId`.
  `POST /api/players` takes an optional `id`. A taken id is a 409.
- A completed tag is one entry. A player added in the name field and the tag they complete are one
  entry, and undo deletes the tag, then the player (`DELETE /api/players/<id>`). Cmd+Z in an empty name
  field cancels the pending tag and leaves the history alone. With text in the field, Cmd+Z is the
  browser's own undo of the typing.
- Steps run one at a time. A failed step clears the history and says why in the status line.
- Undoing a delete restores the clip, its note, its crop, and its tags, but not its `exports` row.
- A crop change is one entry, with the `PATCH` requests that set the clip's crop back and forward. A
  drag on the overlay records one entry when it ends.
- Setting or clearing a video's zoom default is not an entry, because the default belongs to the
  video, not to a clip. Pressing a preset that snaps to it is one crop change.

## Exports

An export is cut from the original. On the session page a clip whose video is offline can't be
picked and says "original offline", and Export all leaves it out. `POST /api/exports` leaves such
clips out too, and refuses a request with only those.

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

## The Mac app

`electron/main.ts` is the whole shell. Electron 45 runs it as TypeScript, since its Node 24 strips
the types, so there is no compile step. `npm run check` type-checks it with `electron/tsconfig.json`.

**Starting.** The shell listens on port 0 on 127.0.0.1. Then it sets `ORIGIN` to that address,
`BODY_SIZE_LIMIT=Infinity`, and `FFMPEG` and `FFPROBE` to its own builds, changes to the app's
folder so the server finds `drizzle/`, and imports `build/handler.js` into its own process. Without
`ORIGIN`, adapter-node assumes https and SvelteKit refuses every form post as cross-site. The
library opens on the first request, as it does under `npm run dev`, so a user's `~/Clipper` and
settings file are the same ones the repo uses.

**The window** opens at 1440x900 and shrinks no smaller than 1100x700. Links and redirects to other
sites open in the user's browser, and a file dropped outside a drop zone never moves the window off
the app. Google refuses to sign in inside an app's window, so YouTube's Connect finishes in the
browser, on the app's port, and the window reloads when it gets focus back. Closing the window
quits the app. `ffmpeg-runner.ts` kills a running ffmpeg on exit, and the library puts its proxy and
reel back in the queue the next time it opens. A second launch focuses the first window, because two
servers on one library would run two job queues over the same files. For the same reason, never
run the app and `npm run dev` on one library at once.

**Profile.** Chromium keeps its profile in `~/Library/Application Support/clipper`, beside the
settings file. With `CLIPPER_LIBRARY` set, the shell moves it to `<library>/.electron`, so a check
never writes to the user's folder.

**ffmpeg.** `electron/fetch-ffmpeg.mjs [arch...]` fetches ffmpeg and ffprobe 9.1 into
`electron/bin/<arch>/` and checks each SHA-256: Martin Riedl's static build for arm64 and evermeet's
for x64, with FFmpeg's `LICENSE.md`. Both builds have libx264, h264_videotoolbox, and drawtext.
`npm run dist` fetches both and joins each pair into one universal binary (see Packaging).
`scripts/verify-reel-sync.mjs`, `verify-reel-music.mjs`, and `verify-reel-crop.mjs` pass with the
arm64 build on this Mac, as with Homebrew's 6.1.1. The Release workflow runs all three with the
app's own ffmpeg on an Apple silicon runner and an Intel runner. The `ffmpeg-static` and
`ffprobe-static` npm packages don't fit:

- `ffmpeg-static` installs only the machine's own architecture.
- Its arm64 ffmpeg is 6.0. In the sync check its audio ran early at every join, from 15 ms in the
  first clip to 50 ms in the fifth, where 6.1.1 holds within 6 ms. Its song mix came out 6 ms short.
- Its x64 ffmpeg, evermeet's 6.1.1, has no drawtext, since drawtext needs harfbuzz from 6.1 on, so
  every reel with a title failed.
- `ffprobe-static`'s arm64 ffprobe is an x86_64 binary that needs Rosetta.

To change builds, run the three reel checks with the new ffmpeg first on `PATH`.

**No rebuild.** better-sqlite3 13 is a Node-API module with a prebuilt binary for each platform in
its `prebuilds/`, so the same `node_modules` serves `npm run dev`, `npm test`, and Electron.
`npmRebuild: false` keeps electron-builder from compiling it. A native module added later without
Node-API prebuilds would need `@electron/rebuild` in a copy of the app. Rebuilding it in the repo's
`node_modules` breaks `npm run dev`.

**Packaging** is `electron-builder.yml`:

- The dmg holds one universal app. electron-builder packs the app twice, once for x64 and once for
  arm64, each with the ffmpeg and ffprobe from `electron/bin/<arch>/`. Then `@electron/universal`
  joins the two packs. It runs `lipo -create` on each Mach-O file that differs between them, so
  `Contents/MacOS/ffmpeg` and `ffprobe` each hold evermeet's x86_64 build and Riedl's arm64 build,
  and macOS runs the half that matches the Mac. Every other file must be the same in both packs.
  better-sqlite3's `darwin-arm64.node` and `darwin-x64.node` are, and `mac.x64ArchFiles` allows
  them, since better-sqlite3 loads the one for `process.arch`. If the two `Contents/Resources/app`
  folders ever differ, the join swaps in an `app.asar` that picks `app-x64` or `app-arm64` at
  launch, and the server loses its working directory. After changing `files`, check that the
  built app has a plain `Contents/Resources/app` folder and no `app.asar`.
- The app is a plain folder, not an asar archive, because the server needs a real working directory
  that holds `drizzle/`.
- ffmpeg and ffprobe go in `Contents/MacOS`, which is where Apple puts helper executables. Their
  license is `Contents/Resources/ffmpeg-LICENSE`. A browser marks every file in a dmg it downloads
  as quarantined. Spawning a quarantined copy of the bundled ffprobe on its own hung on a Gatekeeper
  prompt. Whether Open Anyway on the app also covers its helpers hasn't been tested, since that
  takes the System Settings window and the user's password.
- The app is ad-hoc signed (`identity: "-"`), because arm64 code must carry a signature to run.
  Signing does `Contents/MacOS/clipper` before the helpers beside it, and codesign refuses it while
  they are unsigned, so `electron/after-pack.mjs` gives them an ad-hoc signature first.
- `electron/resources/icon.png` is `static/favicon.svg` drawn at 824 px on a 1024 px canvas.

**Signing later.** Once there is an Apple Developer ID, set `mac.identity` to it (or set `CSC_LINK`
and `CSC_KEY_PASSWORD` in the workflow), `hardenedRuntime: true`, and `notarize: true` with
`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`. `mac.binaries` already signs the
helpers with the app's identity. None of this has been tried yet.

### Releases

1. Run `npm run dist`, copy `clipper.app` out of the dmg, and run `scripts/verify-app.mjs` on it with
   a fresh library and `--song https://www.youtube.com/watch?v=wz1-ZMysDVY`, a 77 s CC BY song.
   The workflow leaves `--song` out, so a release doesn't depend on YouTube answering a GitHub
   runner.
2. `npm version <x.y.z> -m "Release %s"` bumps `package.json` and `package-lock.json`, commits, and
   tags `v<x.y.z>`.
3. Rebase onto `origin/master` if needed (then tag again), push the commit to `master`, then push
   the tag.
4. `.github/workflows/release.yml` builds the universal dmg on an Apple silicon runner. It installs
   the app on an Apple silicon runner and on an Intel runner (`macos-15-intel`). On each, it checks
   with `lipo` that `clipper`, `ffmpeg`, and `ffprobe` hold both x86_64 and arm64, prints which
   ffmpeg build runs there, makes the test footage with the app's own ffmpeg, and runs
   `scripts/verify-app.mjs` and the three reel checks with that ffmpeg.
   Only when both pass does it publish the Release with `GITHUB_TOKEN`. Each check's screenshots
   are artifacts of the run. Running the workflow by hand on a branch builds and checks without
   publishing.

Check for updates in Settings asks GitHub's API for the newest release and links its
`clipper-<version>-universal.dmg`, or the release's page when it has none. `liamjsc/clipper` is
public, so the API answers without a sign-in. The 0.1.0 app looks for a dmg named for its own
architecture, which releases from 0.1.1 on don't have, so it links the release's page instead.

### Checking the app

`scripts/verify-app.mjs` opens the app with `open`, the way Finder does. `open` passes the caller's
environment on, so the script sets `PATH` to Finder's, `/usr/bin:/bin:/usr/sbin:/sbin`, where the
app finds no ffmpeg or Node but its own. It sets `CLIPPER_LIBRARY` and `CLIPPER_SETTINGS` to a
scratch library, adds `--remote-debugging-port`, and drives the window over CDP. It drops a video
with `Input.dispatchDragEvent`, which goes through Chromium's own drag handling. Then it checks the
import, that the proxy runs the bundled ffmpeg, arrow steps and a timeline drag in the editor, a
clip, a reel rendered from a new draft of the session, Reveal in Finder, and that closing the window
during a proxy leaves no ffmpeg running. With `--song <YouTube URL>` it also downloads the song
under Music, checks that `tools/yt-dlp` carries no `com.apple.quarantine`, and renders a second
draft with the song. A library that already has the video skips the drop, so each run needs a
fresh library.

To make a scratch library from a real one, copy `clipper.db` with its `-wal` and `-shm` files,
rewrite the paths stored in `sources`, `folders`, and `reels`, symlink the raw files, and clone
`proxy/`, `thumbs/`, and `reels/` with `cp -c`.

## Verify a change

1. Run `npm test` and `npm run check`.
2. Open the page you changed on `http://127.0.0.1:5173` with the `browser` skill and look at the
   screenshot.
3. For any change to the editor, run
   `node scripts/verify-scrub.mjs http://127.0.0.1:5173/videos/GX010042.MP4 --barcode` on
   test footage, and again without `--barcode` on a real file. It prints playhead updates per
   second while dragging, pictures per second while shuttling (after a 250 ms startup), and seek
   latency. It also checks
   that every arrow-key step shows the next burned-in frame. On 2026-12-11 it measured 59.5 to
   59.9 playhead updates per second while scrubbing, with seeks at 4 to 7 ms. On 2026-12-12,
   with clip bands on the strip, one run per file measured 59.3 to 59.9, the display's 60 Hz
   ceiling, with seeks at 4 to 7 ms. Later that day, with the tag palette and the selected band's
   grips, one run per file measured 59.5 to 59.9, with seeks at 4 to 8 ms. After the palette moved
   to the clip panel, it measured 59.6 to 59.9 with seeks at 4 to 5 ms (median). After the selected
   clip started looping, it measured 59.3 to 59.9 with seeks at 4.4 to 4.8 ms (median). After the
   clip box moved under the clip list, it measured 59.5 to 59.9 with seeks at 4.2 to 4.8 ms
   (median). After the name field replaced the player buttons (2026-12-13), it measured 59.5 to
   59.9 with seeks at 4.0 to 4.9 ms (median), and every check passed headless on both files. It
   stops each shuttle with K, which toggles, so a shuttle that has already stopped at either end of
   the file would start playing again. In headless Chrome its `play L 1x` check
   failed (no pictures) before and after the looping change, so read the 1x result in a real
   window. In the clip box run it passed headless on both files. After the clip rows gained chips
   and the box became a sheet (2026-12-16), a real file measured 59.8 playhead updates per second
   while scrubbing with seeks at 4.7 to 4.8 ms (median), and every check passed headless on both
   files. After Framing joined the clip box (2026-12-18), every check passed headless on the barcode
   footage and on a 150 s cut of `GX010092.MP4`. Use a real file of a minute or more. Each shuttle
   starts mid-strip, so on a 40 s cut 8x forward reached the file's end inside its 2.5 s window and
   measured 53.4 pictures a second, a fail. After the loop's wrap moved to `#outAt` (2026-12-18),
   every check passed headless on both. Read `displayHz` before calling a failed scrub check a
   regression. On 2026-12-19, with the load average at 5, headless Chrome drew at 27 to 50 Hz in two
   runs and both scrub checks failed. Minutes later, the zoom defaults commit and the commit before
   it each passed every check twice at 60 Hz. For a change to the loop, also run
   `scripts/verify-loop.mjs` on a clip of the 60 fps barcode footage, in the editor and with
   `--card` on the Clips page. No loop may show its out frame.
4. For any change near the editor, compare screenshots at 1440x900 before and after, pixel for
   pixel, from the top of the video to the bottom of the timeline, with and without a clip selected
   (`?clip=<id>`). Wait for the video to be ready and the sprite to decode before each shot. See
   Known traps for the sprite strip.
5. For export changes, export a test clip in both modes and check it with ffprobe. Exact mode
   must write `out - in` frames, and the first frame's barcode must equal the in frame.
6. For reel changes, run `scripts/verify-reel-sync.mjs` (every part's audio samples must equal its
   frames × 1600, and no join may be more than 20 ms off). It includes a 2 s title. Then render the
   test footage session and read the barcodes. The first frame of each clip must be its padded in
   frame, and 60 fps footage steps by 2. In ffprobe, the reel's frames must equal the sum of each
   part's `partFrames` and the title's frames. For crop changes, run
   `scripts/verify-reel-crop.mjs`, then render a draft with a held and a moving crop on your own
   server and run the script with `--library` and `--reel` on it.
7. For changes to the Highlights player, run `scripts/verify-timeline-joins.mjs` on a reel of the
   test footage and on a real reel. No line may show a frame past its out frame, and every cut
   must land within two frames. For the song in the preview, run `scripts/verify-preview-music.mjs`
   on a draft of the test footage with a song at a positive and at a negative start. For timeline
   edits, trim a line and read it back with
   `GET /api/reels/<id>`: its ends must be whole frames. Render a draft you trimmed and reordered,
   and read each part's first barcode in the file.
8. For changes to the song mix, run `scripts/verify-reel-music.mjs`, and on a real reel, render it
   with and without a song made by `ffmpeg -f lavfi -i sine=frequency=440:duration=10` and run it
   with `--reels`. For the song's start, render a draft with the click song (`--clicks`) at a
   positive and at a negative start, and run `--beats` on each. `--reels` checks that the audio is
   as long as the video, that the song holds steady,
   loops, and falls over the last 2 s, and that the clips' sound is under it at `original_gain`.
9. For YouTube changes, run `npm test` (the mock tests) and then Connect and Upload against the mock
   (see YouTube). There is no real upload until a user connects.
   For songs from YouTube, download a short Creative Commons video on your own server with a
   scratch library whose `tools/` is empty, so it fetches yt-dlp too. Then check the file with
   ffprobe and render a reel with it. In the Mac app, run `verify-app.mjs` with `--song`.
10. For changes to the Mac app or its packaging, run `npm run app` once, then
   `scripts/verify-app.mjs .` on a scratch library. For packaging, also run `npm run dist` and the
   same script on the app copied out of the universal dmg. An Apple silicon Mac runs only the
   app's arm64 half. To check the x86_64 half, run the Release workflow by hand on your branch
   (see Releases).

To test without touching the user's library, run the server with `CLIPPER_LIBRARY=/tmp/<dir>`
on another port. To test the settings file or YouTube, add `CLIPPER_SETTINGS=/tmp/<file>`.

To test a failed write, run the production build
(`CLIPPER_LIBRARY=/tmp/<dir> HOST=127.0.0.1 PORT=<port> node build`) and stop it. Under
`npm run dev`, Vite reloads the page when the server comes back, which drops the editor's state.

## Known traps

- GoPro `creation_time` is a real UTC instant on the cameras seen so far. Session dates and
  default names use its local time. SQLite's `date(x, 'localtime')` and JavaScript's `Date` both use
  the server process's time zone, so migration 0005 and `sessionDate` agree only when they run in
  the same zone.
- Two sessions on one date that nobody named both export to `clips/<date>/`, and their clip files
  can have the same names. Name one of them before exporting both.
- The GoPro H.264 files seen so far have a 60-frame GOP with B-frames. The HEVC files have a
  30-frame GOP with no B-frames. Chrome plays both originals, and the editor still uses proxies.
- In ffmpeg 6.1, a `tile` output in the same pass as the proxy stops `-progress` until the end.
  That is why the sprite is a second pass.
- SvelteKit's `replaceState` writes the address but leaves `page.url` at the address the page
  loaded with, and it stores that old address in the history entry. Back to the entry then navigates
  with the old `page.url` while the address bar shows the new one. The Clips page reads
  `location.search` after a navigation for this reason.
- `vitest` runs `svelte-kit sync`, which makes the dev server reload open pages. Browser checks
  that run during a test run can lose their page.
- drizzle-kit 0.31 leaves `ON DELETE` off a foreign key that it adds with `ALTER TABLE ... ADD` in
  SQLite. Check the generated SQL. `drizzle/0001_footage_folders.sql` adds it by hand.
- The `sqlite3` command line runs with foreign keys off, so a delete there leaves orphan rows. Run
  `PRAGMA foreign_keys = ON;` first.
- File names are unique in a library, so a copy of a recording in a second footage folder is
  skipped, not imported twice. A video moved to another footage folder or subfolder reattaches its
  source on the next scan (see Data shape). Until 2026-12-18 it was skipped, and its old row stayed
  missing until the file was back where it was.
- SvelteKit gives a route a null `request.body` when the request has no `Content-Type`, so the
  importer always sends `application/octet-stream`.
- Chrome rasters the timeline's sprite strip in one of two ways from one load to the next. Two
  screenshots of the same editor can differ by about 42,000 pixels, all inside the strip's rows and
  none in the video or the bands. Compare several shots of each side before calling a difference a
  change.
- A proxy encode slows copies: a 1.4 GB upload took 1.1 s with no encode running, and 4 to 7 s
  while two ran.
- ffmpeg's input `-ss` keeps the first frame that starts at or after the target, so seeking to the
  middle of frame n (as `seekTime` does for Chrome) gives frame n+1. To pull frame n out of a file
  with ffmpeg, seek to its start.
- Headless Chrome leaves an unmuted `<video>` at its start with `paused` false. Mute it to check
  playback there.
- Under `npm run dev`, a route that cancels the request body (`request.body.cancel()`) makes Vite
  drop the connection, and the client gets an empty reply. Read the body to the end instead, as
  `POST /api/music` does for a song it already has.
- `npm run check` also runs `svelte-kit sync`, so it reloads open pages the way `vitest` does.
- `applyAction` with a successful result calls SvelteKit's `reset_focus`, which moves focus to the
  body. `use:enhance`'s `update()` calls it. A form that saves on change loses the keyboard after
  each save, so typing a date stopped after its first segment. The session's Details card calls
  `invalidateAll` itself on success and keeps `applyAction` for errors.
- After a change elsewhere in the editor, Chrome can draw a few rounded corners in the player
  column one to eight levels apart, with no edge moving. After the clip sheet, 13 corner pixels
  differed, and the same 13 differed with the sheet's shadow, position, and clip turned off. Before
  calling a pixel difference a change, look at where it is.
- Svelte removes an input's `value` attribute once the page hydrates, so a form reset empties an
  input written as `value={...}`. `use:enhance` resets the form after every successful action. A
  form that edits a saved row passes `update({ reset: false })`, as `keep` does on the Players
  page. Without it, Save left the row's fields empty.
- A shell started by an Electron app may export `ELECTRON_RUN_AS_NODE=1`, and Electron then runs as
  plain Node. `npm run app` clears it. `open` passes the caller's environment to the app it opens,
  so `verify-app.mjs` clears it there too.
- In an ES module main, a top-level `await app.whenReady()` never resolves, because Electron holds
  back `ready` until the main module has finished. `electron/main.ts` uses `.then`.
- Electron 45 downloads its binary the first time it runs, not during `npm ci`.
- yt-dlp with no JavaScript runtime gets 403s from YouTube on some downloads, and prints only a
  warning about it. See Songs from YouTube.
- ffmpeg 9.1 treats the reel's colour options (`REEL_COLOR`) as a format to convert to, where 6.1.1
  only wrote them as tags. 9.1 reads a source with no colour tags as BT.601 and converts it to BT.709
  through RGB before the encoder. Liam's GoPro files are tagged BT.709, so both versions write the
  same pixels for them. On 2026-12-18 a lossless move part of `GX010097.mp4` came out identical,
  and a hold matched at 86 dB. `verify-reel-crop.mjs`'s generated source has no tags, so its hold
  scores about 10 dB lower on 9.1.
- On 2026-12-18 the Intel runner failed 2 of 5 runs of `verify-app.mjs` the same way. Right after
  the editor saved a clip, the Highlights page fired no load event in 30 s. The other 3 runs, on the
  same app, passed every check, and the release went out on a re-run of the failed job
  (`gh run rerun <id> --failed`). The cause isn't known. The Highlights server load reads only the
  database, and on this Mac the page fires load within 0.2 s even with the CPU throttled 8x. The
  script now logs a missing load event with the requests in flight, saves
  `mac-highlights-loading.png`, and goes on to wait for Render. Read that line in the next run
  that shows it.
- A throw in an `$effect` can leave the page's components on their first render, and the only sign
  is a page error. On 2026-12-19, `ReelPlayback` read the first line of an empty draft that had a
  title, inside the page's `playback.load` effect. The strip never rendered again with its measured
  width, even after a press, so it drew the Title block 0 px wide. When a component looks stale,
  read the page errors first.
- A Playwright click on a link the Mac app sends to the browser needs `noWaitAfter`, because the
  window cancels its own navigation.
