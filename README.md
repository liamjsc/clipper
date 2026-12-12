# clipper

Cut basketball game footage into tagged clips. clipper runs on your Mac and you use it in
Chrome. Point it at a game's GoPro files, mark every play with in and out points, tag who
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

## Your library

clipper keeps its own files in one library folder. It starts with `~/Clipper`:

| Folder | What's in it |
|---|---|
| `raw/` | A footage folder that clipper scans from the start. You can copy a game's `.MP4` files here from the GoPro card's `DCIM/100GOPRO`, or leave them where they are and add their folder. |
| `proxy/`, `thumbs/` | Small copies for smooth scrubbing, made by clipper. |
| `clips/` | Exported clips, one folder per game. |
| `clipper.db` | Your games, clips, tags, and players, and where your footage is. |

Back up or move the library as one thing. To use a different library, press **Change** next to
its path at the top of the Library page and choose a folder. clipper switches to it at once,
creates what it needs there, and opens it again the next time it starts. Each library has its own
games and clips, so switching back shows the old ones again.

Chrome can't tell clipper which folder you picked in its own file picker, so clipper has its own
folder browser. It has shortcuts for Home, Desktop, Downloads, Movies, and each drive, and a box
where you can paste a path.

## Add footage

Your footage can be anywhere: in the library's `raw/`, on another drive, or on the GoPro card.
clipper reads each file where it is and never copies, changes, or deletes it. The **Footage**
section of the Library page lists where clipper looks:

- **Add folder** adds a folder. clipper reads the videos at its top level, not in its subfolders.
- **Add file** adds one `.mp4` or `.mov` file.
- **Remove** stops clipper reading a folder or file. Its games and clips stay, marked missing,
  until you add the folder or file again.

Each time you open the Library page or press **Rescan**, clipper reads every footage folder and
imports the new files. It groups a recording's chapters (`GX010042.MP4`, `GX020042.MP4`, ...)
together, and puts files recorded within 3 hours of each other into one game. Rename a game or
move a file to another game from the Library page.

Each file then gets a scrubbing proxy in the background. The Library shows its progress. On an
M1 Pro, a 1080p file takes about 4 to 6 seconds per minute of footage, so a 20-minute file is
ready in under 2 minutes. When a file's row says **Open**, it's ready to cut. Click anywhere on
the row to open it in the editor.

If a file disappears, for example because its drive is unplugged, clipper marks it missing and
keeps its clips. It comes back on its own the next time clipper finds the file. Add each game's
files only once. Copies of the same files in two folders show up twice.

## Keys

In a file's editor:

| Key | Does |
|---|---|
| K or Space | Play or pause |
| J, L | Shuttle back or forward. Press again for 2x, 4x, 8x. K stops. |
| ← → | One frame back or forward |
| Shift + ← → | One second |
| ↓ ↑ | Ten seconds back or forward |
| I, O | Mark in, mark out at the playhead. O with no in marks the in 8 seconds earlier. |
| [ ] | Move the mark nearest the playhead one frame |
| Enter | Save the clip, or the changes to the selected clip. The **Save clip** button next to the IN and OUT times does the same. |
| Esc | Clear the marks, or leave the selected clip |
| S, A, B, T, R, V, F | Tag the clip you just saved, or the selected one. S score, A assist, B block, T steal, R rebound, V turnover, F foul. |
| 2, 3 | After S, the points |
| 1 to 9, 0 | The player with that hotkey |
| + | Add a player |
| Delete | Delete the selected clip |
| Cmd + Z | Undo the last change to a mark, a clip, or a tag. Ctrl + Z works too. |
| Cmd + Shift + Z | Redo |

You can also drag on the timeline to scrub, hover it to preview, and click a clip in the list to
select it. On the timeline, saved clips are green bands with their number at the left end. Hover
one to see its times and tags, and click its number or its bottom bar to select it. The in and out
you are marking are the purple I and O handles, which you can drag. The line under the timeline
says what Enter does next.

Undo history lasts until you reload the page or open another file. Player hotkeys, teams, and
gyms live on the **Players** page.

## Export

On a game's page, press **Export all**, or check some clips and press **Export selected**. Files
go to `clips/<date>-<game name>/` in your library, named like `03-04-23-score3-liam_assist-ben.mp4`.

- **Copy** is the default. It keeps the original quality and takes about a second per clip. It
  cuts at the camera's keyframes, so a clip can start up to 2 seconds before your in point.
- **Exact** re-encodes the clip so it starts and ends on the frames you marked. A 5-second clip
  takes about 2 seconds.

Exporting a clip again replaces its earlier file.
