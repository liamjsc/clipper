# clipper

Cut basketball game footage into tagged clips. clipper runs on your Mac and you use it in
Chrome. Copy a game's GoPro files into a folder, mark every play with in and out points, tag who
scored, assisted, or blocked, and export the plays as separate files.

## Install

You need macOS, [Node.js 22](https://nodejs.org), Google Chrome, and ffmpeg:

```sh
brew install ffmpeg
git clone git@github.com:liamjsc/clipper.git
cd clipper
npm ci
```

## Run

```sh
npm run dev
```

Then open <http://127.0.0.1:5173> in Chrome. clipper listens only on `127.0.0.1`, so other machines can't reach it.

## Where footage goes

clipper keeps everything in one library folder, `~/Clipper`:

| Folder | What's in it |
|---|---|
| `raw/` | Your original files. Copy the game's `.MP4` files here from the GoPro card's `DCIM/100GOPRO`. clipper never changes them. |
| `proxy/`, `thumbs/` | Small copies for smooth scrubbing, made by clipper. |
| `clips/` | Exported clips, one folder per game. |
| `clipper.db` | Your games, clips, tags, and players. |

Back up or move the whole folder as one thing. To use another folder, start clipper with
`CLIPPER_LIBRARY=/path/to/folder npm run dev`.

Open the Library page and press **Rescan raw/**. clipper reads each new file, groups a
recording's chapters (`GX010042.MP4`, `GX020042.MP4`, ...) together, and puts files recorded
within 3 hours of each other into one game. Rename a game or move a file to another game from
the Library page.

Each file then gets a scrubbing proxy in the background. The Library shows its progress. On an
M1 Pro, a 1080p file takes about 4 to 6 seconds per minute of footage, so a 20-minute file is
ready in under 2 minutes. When a file says **Open**, it's ready to cut.

## Keys

In a file's editor:

| Key | Does |
|---|---|
| Space | Play or pause |
| J, K, L | Shuttle back, stop, forward. Press J or L again for 2x, 4x, 8x. |
| ← → | One frame back or forward |
| Shift + ← → | One second |
| ↓ ↑ | Ten seconds back or forward |
| I, O | Mark in, mark out at the playhead. O with no in marks the in 8 seconds earlier. |
| [ ] | Move the mark nearest the playhead one frame |
| Enter | Save the clip (or the changes to the selected clip) |
| Esc | Clear the marks, or leave the selected clip |
| S, A, B, T, R, V, F | Tag the clip you just saved, or the selected one. S score, A assist, B block, T steal, R rebound, V turnover, F foul. |
| 2, 3 | After S, the points |
| 1 to 9, 0 | The player with that hotkey |
| + | Add a player |
| Delete | Delete the selected clip |

You can also drag on the timeline to scrub, hover it to preview, and click a clip in the list to
select it. Player hotkeys, teams, and gyms live on the **Players** page.

## Export

On a game's page, press **Export all**, or check some clips and press **Export selected**. Files
go to `~/Clipper/clips/<date>-<game name>/`, named like `03-04-23-score3-liam_assist-ben.mp4`.

- **Copy** is the default. It keeps the original quality and takes about a second per clip. It
  cuts at the camera's keyframes, so a clip can start up to 2 seconds before your in point.
- **Exact** re-encodes the clip so it starts and ends on the frames you marked. A 5-second clip
  takes about 2 seconds.

Exporting a clip again replaces its earlier file.
