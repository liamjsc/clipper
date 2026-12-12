# clipper

Cut pickup basketball footage into tagged clips. clipper runs on your Mac and you use it in
Chrome. Bring in a run's GoPro files, mark every play with in and out points, tag who scored,
assisted, or blocked, and export the plays as separate files.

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
| `raw/` | Videos you drop on the Library are copied here. It is also a footage folder, so clipper reads any video you put here yourself. |
| `proxy/`, `thumbs/` | Small copies for smooth scrubbing, made by clipper. |
| `clips/` | Exported clips, one folder per session. |
| `reels/` | Highlight videos, one file each. See Make a highlight. |
| `clipper.db` | Your sessions, clips, tags, and players, and where your footage is. |

Back up or move the library as one thing. To use a different library, press **Change** next to
its path and choose a folder. The path is under **Footage and library** in layout A, in the left
rail in layout B, and on the Import page in layout C. clipper switches to it at once, creates what
it needs there, and opens it again the next time it starts. Each library has its own sessions and
clips, so switching back shows the old ones again.

Chrome can't tell clipper which folder you picked in its own file picker, so clipper has its own
folder browser. It has shortcuts for Home, Desktop, Downloads, Movies, and each drive, and a box
where you can paste a path.

## Get your videos in

There are two ways in. Copy videos into the library, or read a folder of them where it is.

### Copy them in

Drag videos from Finder, or straight off a camera's SD card, anywhere onto the Library, or press
**Choose videos**. clipper copies each one into the library's `raw/` folder and imports it. Each
file shows its progress, then the session it went to. Once every file says **Added**, the card is
safe to eject.

- Only `.mp4` and `.mov` files are copied. A file clipper already has is skipped.
- Nothing is copied unless every file fits on the library's disk with 1 GB to spare.
- On a session's page, **Add videos to this session** puts them in that session whenever they
  were recorded. The Import page (layout C) lets you choose: by recording time, one new
  session, or a session you already have.
- A different file with a name `raw/` already has is refused, as happens when two cards both
  count from `GX010001.MP4`. Rename it and drop it again.
- On an M1 Pro a 1.4 GB file copies in about 2 seconds when no proxy is being made. An SD card
  reader is usually slower than that.

### Read a folder in place

Footage can also stay where it is: on another drive, or on the GoPro card. clipper reads each
file where it is and never copies, changes, or deletes it. The **Footage** list shows where
clipper looks:

- **Add folder** adds a folder. clipper reads the videos at its top level, not in its subfolders.
- **Add file** adds one `.mp4` or `.mov` file.
- **Remove** stops clipper reading a folder or file. Its sessions and clips stay, marked missing,
  until you add the folder or file again.

Each time you open the Library or press **Rescan**, clipper reads every footage folder and imports
the new files.

If a file disappears, for example because its drive is unplugged, clipper marks it missing and
keeps its clips. It comes back on its own the next time clipper finds the file. Add each run's
files only once. Copies of the same files in two folders show up twice.

### Sessions

clipper groups a recording's chapters (`GX010042.MP4`, `GX020042.MP4`, ...) together, and puts
videos recorded within 3 hours of each other into one session, such as your Thursday night run or
your Sunday morning run. A new session is named after the weekday and time it started. It is
"Thursday night run" from 6 pm, "Sunday morning run" before noon, and "Friday afternoon run"
otherwise. Click the
name on the session's page to rename it. Each video's row there can move it to another session or
a new one.

Each video then gets a scrubbing proxy in the background, and the Library shows its progress. On
an M1 Pro, a 1080p file takes about 4 to 6 seconds per minute of footage, so a 20-minute file is
ready in under 2 minutes. Then click its row to open it in the editor.

## Library layouts

The Library comes in three layouts while Liam picks one. Switch with **Layout** at the top right,
or add `?ui=a`, `?ui=b`, or `?ui=c` to the address. clipper remembers the last one in this
browser.

- **A, Cards.** One card per session with four frames from its videos, its clip and untagged
  counts, and the players tagged in it. A card opens the session's page.
- **B, Feed.** Every video on one page, newest session first, each with its clip count, a tally
  of who is tagged, and a map of where its clips are. The rail on the left jumps between sessions.
- **C, Table.** Every video in one table that sorts by any column, with chips that filter by
  player or action. The panel on the right lists the selected video's clips. **Import videos**
  opens the Import page.

## Keys

In a file's editor:

| Key | Does |
|---|---|
| K or Space | Play or pause |
| J, L | Shuttle back or forward. Press again for 2x, 4x, 8x. K stops. |
| ← → | One frame back or forward |
| Shift + ← → | One second |
| ↓ ↑ | Ten seconds back or forward |
| I, O | Mark the in and out of a new clip at the playhead. O with no in marks the in 8 seconds earlier. |
| [ ] | Move the mark nearest the playhead one frame |
| Enter | Save the new clip. While you edit a clip, save its new in and out. The button next to the IN and OUT times does the same. |
| E | Edit the selected clip's in and out |
| S, A, B, T, R, V, M | Tag the selected clip: S score, A assist, B block, T steal, R rebound, V turnover, M move |
| 1 to 9, 0 | After an action key, the player with that hotkey |
| + | Add a player. After an action key, the new player gets the tag. |
| Esc | Save a waiting tag with no player, cancel an edit, or clear the marks and the selection |
| Delete | Delete the selected clip |
| Cmd + Z | Undo the last change to a mark, a clip, a tag, or a player added while tagging. Ctrl + Z works too. |
| Cmd + Shift + Z | Redo |

You can also drag on the timeline to scrub, hover it to preview, and click a clip in the list to
select it. On the timeline, saved clips are green bands with their number at the left end. Hover
one to see its name and times, and click its number or its bottom bar to select it. The in and out
you are marking are the purple I and O handles, which you can drag. The status line, at the top
of the tag box in the clip list, says what the next key does.

Undo history lasts until you reload the page or open another file.

## Tag a clip

The clip you just saved is selected, and so is any clip you click. To tag it:

1. Press an action key, or click the action in the **Tag** row. The **Tag** and **Player** rows
   sit under the selected clip in the clip list, or at the top of the list when no clip is selected.
2. Press the player's digit, or click them in the **Player** row. To tag someone who isn't a
   player yet, press + or click **New**, type their name, and press Enter. They get the next free
   digit and the tag.
3. Press another action key to tag the same clip again, or I and O to mark the next clip.

A tag doesn't need a player. Esc, or the next action key, saves it with none. Until a tag has its
player, it shows dashed on the clip and nothing is saved. Cmd + Z cancels it.

A clip is named after its tags. It is "Clip 4" until it has one, then "Linh Move 1 + Brian Score
3". The number counts that player's tags of that action in the session, in clip order. A tag with no
player is the action alone, like "Steal".

After every change, "✓ Saved" shows beside the status line and on the clip for two seconds. If a change
fails, the line says "Not saved" and why, in red. Whatever you were doing stays as it was, so press
the same key again to retry.

Actions, player hotkeys, and gyms live on the **Players** page. You can rename an action, give it
another key, add one, or delete one that no tag uses. E, I, J, K, L, and O belong to the editor.
More than ten players is fine. Players past the tenth have no digit, so you click them instead.

## Edit a clip

Selecting a clip never changes it. I and O always mark a new clip, even with a clip selected.

To move a selected clip's in or out, press E or click **Edit** on its row. Its in and out become
the marks. Adjust them with I, O, [ and ], then press Enter. Esc leaves the clip as it was. You can
also drag the grips at the edges of the selected clip's band on the timeline. The clip saves when
you let go, and Cmd + Z undoes the whole drag.

## Export

On a session's page, press **Export all**, or check some clips and press **Export selected**. Files
go to `clips/<date>-<session name>/` in your library, named like `03-04-23-score3-liam_assist-ben.mp4`.

- **Copy** is the default. It keeps the original quality and takes about a second per clip. It
  cuts at the camera's keyframes, so a clip can start up to 2 seconds before your in point.
- **Exact** re-encodes the clip so it starts and ends on the frames you marked. A 5-second clip
  takes about 2 seconds.

Exporting a clip again replaces its earlier file.

## Make a highlight

A highlight is one video made from a set of clips, such as Thursday's run or every play Andrew
was tagged in. Open **Highlights** in the top bar. **Highlights** on a session, or next to a player
on the Players page, opens it with that session or player already picked.

1. Pick sessions, players, and actions. A kind with nothing picked takes everything. A clip
   matches when one of its tags has a picked player and a picked action, so Andrew and Steal
   finds Andrew's steals.
2. The right side lists the matching clips in order with the reel's length. Click a thumbnail to
   play the clip as the reel will cut it. Press × to leave a clip out of this reel. It moves to
   **Left out**, where a click puts it back.
3. Set the padding. Each clip runs this long before and after your marks, 1.5 seconds each by
   default, which leaves room to cut to music later. **Order** sorts by time, groups by player,
   or shuffles. A shuffle keeps its order until the clips change.
4. Name the reel or keep the suggested name, and press **Render**.

The reel renders in the background, clip by clip, and plays on the page when it is ready. On an
M1 Pro it renders about 4.5 times faster than it plays, so a 2-minute reel takes about 30
seconds. It is saved as `reels/<name>-<date>.mp4` in your library, 1080p at 30 frames a second.
It opens with a 2.5-second title card showing its name and date, and each clip's name shows in the
lower left for its first 2 seconds. Turn off the title card, the captions, or the sound before you
render if you don't want them. Footage shot at 60 frames a second plays at 30 in a reel.

A reel keeps the clips and spans it rendered. **Re-render** saves what the page shows into the
reel and renders it again, so clips marked or tagged since then join it. **New reel** starts
another reel from the same picks. The **Reels** list opens, plays, reveals, and deletes past reels.
Deleting a reel deletes its file too.
