# clipper

Cut pickup basketball footage into tagged clips. clipper runs on your Mac, as an app or from this
repository in Chrome. Bring in a run's GoPro files, mark every play with in and out points, tag who
scored, assisted, or blocked, and export the plays as separate files.

## Install

**The Mac app** needs nothing else installed. [docs/install.md](docs/install.md) walks through
downloading it, the first open, and updates, for someone who has never used Terminal.

**From the repository**, you need macOS, [Node.js 22](https://nodejs.org), Google Chrome, and
ffmpeg:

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
| `raw/` | Videos you import are copied here. It is also a footage folder, so clipper reads any video you put here yourself, in subfolders too. clipper needs these originals to render highlights and export clips. After you render, you can delete them and put them back later. See Free up space. |
| `proxy/`, `thumbs/` | Small copies for smooth scrubbing, made by clipper. |
| `clips/` | Exported clips, one folder per session, named by its date. |
| `reels/` | Highlight videos, one file each. See Make a highlight. |
| `music/` | Songs for highlights. See Add a song. |
| `tools/` | yt-dlp, which downloads songs from YouTube. clipper gets it the first time you use a YouTube link. |
| `clipper.db` | Your sessions, clips, tags, and players, and where your footage is. |

Back up or move the library as one thing. **Settings** in the top bar shows every one of these
folders with **Reveal in Finder**, how much space each part takes, and the free space on the
library's disk. To use a different
library, press **Change** there, or next to the path on the Import page, and choose a folder.
clipper switches to it at once, creates what it needs there, and opens it again the next time it
starts. Each library has its own sessions and clips, so switching back shows the old ones again.

Chrome can't tell clipper which folder you picked in its own file picker, so clipper has its own
folder browser. It has shortcuts for Home, Desktop, Downloads, Movies, and each drive, and a box
where you can paste a path.

## Get your videos in

There are two ways in. Copy videos into the library, or read a folder of them where it is.

### Copy them in

Press **Import videos** on the Videos page, then drag videos from Finder, or straight off a camera's
SD card, onto the page, or press **Choose videos**. clipper copies each one into the library's `raw/`
folder and imports it. Each file shows its progress, then the session it went to. Once every file
says **Added**, the card is safe to eject.

- Only `.mp4` and `.mov` files are copied. A file clipper already has is skipped.
- Nothing is copied unless every file fits on the library's disk with 1 GB to spare.
- File names are unique in a library, whatever their case. A different file with a name the library
  already has is refused, as happens when two cards both count from `GX010001.MP4`. Rename it and
  drop it again.
- On an M1 Pro a 1.4 GB file copies in about 2 seconds when no proxy is being made. An SD card
  reader is usually slower than that.

### Read a folder in place

Footage can also stay where it is: on another drive, or on the GoPro card. clipper reads each
file where it is and never copies, changes, or deletes it. The **Footage** list shows where
clipper looks:

- **Add folder** adds a folder. clipper reads the videos in it and in its subfolders.
- **Add file** adds one `.mp4` or `.mov` file.
- **Remove** stops clipper reading a folder or file. Its sessions and clips stay, marked missing,
  until you add the folder or file again.

Each time you open the Videos page or press **Rescan**, clipper reads every footage folder and
imports the new files. A file with a name the library already has is skipped, and the Videos page
says where the other one is. A file with the name of a video that is not on this disk brings that
video back instead.

If a file disappears, for example because its drive is unplugged or you deleted it, clipper shows
the video as not on this disk and keeps its clips. It comes back on its own the next time clipper
finds the file, in any footage folder and at any path.

### Sessions

A session is one night's videos. clipper puts each video in the session of the day the camera
recorded it, and a video recorded before 4 am counts toward the day before, so a run that crosses
midnight stays together. A session is named after its date, such as "Thursday, July 9, 2026".

The camera's clock can be wrong, so you can fix a session on its page:

- Click the name to rename it. Clear the name to go back to the date.
- Change its **Date** or **Gym** under **Details**, and it saves. Type **Notes** and press Enter
  or **Save**. A session you haven't named follows its new date.
- To split off a second run on the same day, choose **Move to a new session** on a video. Move the
  rest of that run's videos into it from their own rows.

Videos you import later from the same day join the session that holds that day's other videos,
even after you change its date.

Each video then gets a scrubbing proxy in the background, and the Videos page shows its progress. On
an M1 Pro, a 1080p file takes about 4 to 6 seconds per minute of footage, so a 20-minute file is
ready in under 2 minutes. Then double-click its row to open it in the editor. A video's address is
its file name, such as `http://127.0.0.1:5173/videos/GX010092.MP4`.

## The Videos page

**Videos**, the first page, lists every video by day, newest first, like folders. Each day is
headed by its date, then its gym if you set one on the session's page, its video and clip counts,
**Clips**, and **Highlights**. The date opens the session's page. Press the arrow beside a date to fold its
videos away. The page remembers which days you folded, in this browser.

Each video's row shows its thumbnail, file name, the time it was recorded, its length, its clips,
how many are untagged, and its proxy. Click a row, or press ↑ and ↓, and the panel on the right
shows that video and lists its clips. Click a clip there to open the video at that clip, or press
**Browse all clips from this video** under the list to see them on the Clips page. Press Enter or
double-click a row to open the video in the editor.

A video whose file is not on this disk stays in the list, faded, and its proxy column reads "not on
this disk". It still opens in the editor. Red marks a proxy that failed, or a video whose folder you
removed from **Footage**.

## Browse your clips

**Clips**, in the top bar, shows every clip in the library as a card, newest first. A card shows the
frame at the clip's in point, the clip's number in its video, its players, its play types, and a
line with the session's date, the video's file name, and the clip's length. A framed clip's card
shows its zoom, such as "2×", in the corner (see Frame a clip). The file name opens the editor at
that clip. Above the cards is how many show and how long they run together.

- **Filter.** Pick a **Session**, a **Player**, or a **Play type**, the same chips as on the
  Highlights page. They match the same way, so Andrew and Steal finds Andrew's steals. Type in **Find a
  clip** to match a player's full name, a play type, or the clip's name. Every word you type has to
  match. Each chip shows how many clips you would see if it were the only one picked in its group.
  **Sort** puts the newest, oldest, longest, or shortest clips first. The page's address carries
  the filter, so you can bookmark it. **Clear filter** shows every clip again.
- **Watch.** Move the pointer across a thumbnail to flip through the clip. Click the thumbnail to
  play the clip in its card, over and over, and click it again to stop. One card plays at a time.
- **Make a highlight.** **Create highlight** opens the Highlights page with the same sessions,
  players, and play types picked and the timeline filled from them. What you typed and the sort
  stay behind. With nothing picked, it opens Highlights with no picks, ready for you to fill.

**Clips** on a day on the Videos page or next to a player on the Players page opens the Clips page
with that session or player picked.

| Key | Does |
|---|---|
| / | Goes to **Find a clip** |
| Esc | Clears **Find a clip**, then leaves it. Elsewhere, stops the card that is playing. |
| ← → ↑ ↓ | Moves between cards |
| Enter | Plays or stops the card you are on |
| E | Opens the card's clip in the editor |

## Delete a video

Press **Delete** on the video's row on the Videos page, or **Delete video** at the top of its editor.
clipper asks first, naming the file and how many clips go with it. The video file goes to the
Trash, where you can put it back, and its clips and their tags are deleted. Exported clips and
rendered highlights stay. A session with no videos left is deleted too.

## Keys

In a file's editor:

| Key | Does |
|---|---|
| K or Space | Play or pause. With a clip looping, play or pause the loop. |
| J, L | Shuttle back or forward. Press again for 2x, 4x, 8x. K stops. A looping clip stops looping and stays selected. |
| ← → | One frame back or forward |
| Shift + ← → | One second |
| ↓ ↑ | Ten seconds back or forward |
| I, O | Mark the in and out of a new clip at the playhead. O with no in marks the in 8 seconds earlier. |
| Shift + I, Shift + O | Go to the in or out mark, or with no marks, to the selected clip's in or out |
| [ ] | Move the mark nearest the playhead one frame |
| Enter | Save the new clip. While you edit a clip, save its new in and out. The button next to the IN and OUT times does the same. With no marks set and a clip selected, Enter is **Done · Esc** and deselects the clip. |
| E | Edit the selected clip's in and out |
| S, A, B, T, R, V, M, F, W | Tag the selected clip: S score, A assist, B block, T steal, R rebound, V turnover, M move, F free throw, W ball movement. Then type a name. See Tag a clip. These are the keys a new library starts with. The **Players** page lists yours. |
| + and − | While you frame a clip, zoom the box in or out by 0.1× |
| Esc | Cancel a tag that waits for its player, stop framing, cancel an edit, or clear the marks and deselect the clip |
| Delete | Delete the selected clip |
| Cmd + Z | Undo the last change to a mark, a clip, a clip's framing, a tag, or a player added while tagging. Ctrl + Z works too. In the name field, Cmd + Z undoes your typing, or with the field empty cancels the tag. |
| Cmd + Shift + Z | Redo |

You can also drag on the timeline to scrub and hover it to preview. The clip list shows the clips
in the open file, numbered from 1 in that file. On the timeline, saved clips are green bands with
their number at the left end. Hover one to see its name and times. The in and out you are marking
are the purple I and O handles. The status line, in the box under the clip
list, says what the next key does.

## Select a clip

Click a clip in the list, its ▶, or its number or bottom bar on the timeline. The clip plays from
its in to its out over and over, and never runs past its out. K pauses it, and K again plays on from
where it stopped. Dragging the playhead stays inside the clip while it is selected.

The selected clip's name and tags, **Edit**, **Done · Esc**, and **Framing** sit in a box under the
clip list, with the status line, the **Tag** row, and the name field. The box stays where it is when
you scroll the list, so you can tag a clip whose row has scrolled out of view. Press × on a tag in
the box to remove it.

To go back to plain scrubbing, press Enter or Esc, press **Done · Esc**, or click the timeline outside the
clip's band. The loop stops and the playhead stays where it is, or moves to where you clicked.

Undo history lasts until you reload the page or open another file.

## Tag a clip

The clip you just saved is selected, and so is any clip you click. To tag it:

1. Press an action key, or click the action in the **Tag** row, in the box under the clip list. A
   name field opens under the row, labeled with the action, such as **Score**.
2. Type the first letters of the player's name. The players who match show under the field, best
   match first, with the first one highlighted. Press Enter or Space to tag that player, or click
   any of them.
3. Press another action key to tag the same clip again, or I and O to mark the next clip.

So S, d, a, Enter gives Dan a Score when he is the first match for "da".

Players whose first name starts with what you typed come first, then players whose last name does,
then players whose name holds it anywhere. Within each of those, the players you tagged most
recently come first, and players you have never tagged follow by name. With nothing typed, the
field lists the six players you tagged most recently.

In the name field:

| Key | Does |
|---|---|
| Letters, digits | Narrow the players. K, J, L, I, and O type here too, and the video stays where it is. |
| Enter, Space | Tag the highlighted player. With nothing typed, nothing is highlighted until you press an arrow, and Enter saves the tag with no player. When no player matches, Space types a space. |
| ← → ↑ ↓ | Move the highlight |
| Esc | Cancel the action. Nothing is saved. A second Esc deselects the clip. |

To tag someone who isn't a player yet, type their name. When no player matches, the row offers
**Add**, and Enter adds them as a player and tags them. Space types a space only while no player
matches, so a new player whose name starts like an existing player's, such as Dan Smith when you
have Dan Thompson, is added on the **Players** page.

Until a tag has its player, it shows dashed in the box and nothing is saved. Clicking outside the
field, choosing another clip, or **Done · Esc** cancels it, as Esc does.

An assist and its score take one run of keys. Press A, type the passer's name, and press Space or
Enter. The field's label changes to **Scorer**, and the next name you pick gets a Score tag. So A,
l, i, Space, b, r, Enter gives the clip an assist for Linh and a score for Brian when they are the
first matches for "li" and "br", and the clip reads "Linh → Brian". To keep the assist alone, press
Enter or Esc with the Scorer field empty, or click **Assist only**.

A clip is named after its players, in the order you tagged them: "Linh → Brian" for an assist and
its score, "Dan, Andrew" for other plays. It is "Clip 4" until one of its tags has a player. Its
tags show as chips under the name in the clip list, like "Assist · Linh". Where a page has room for
one line of text, the actions follow the name: "Linh → Brian · Assist, Score". When two players in a
session share a first name, each name adds the next initial, like "Dan T".

After every change, "✓ Saved" shows beside the status line and on the clip for two seconds. If a change
fails, the line says "Not saved" and why, in red. Whatever you were doing stays as it was, so press
the same key again to retry. A tag that fails goes back to its name field, empty, so type the name
again.

Players, actions, and gyms live on the **Players** page. You can rename an action, give it another
key, add one, or delete one that no tag uses. E, I, J, K, L, and O belong to the editor. An action
can also have its own padding for highlights. See Make a highlight.

## Edit a clip

Selecting a clip never changes it. I and O always mark a new clip, even with a clip selected.

To move a selected clip's in or out, press E or click **Edit** in the box under the clip list. Its
in and out become the marks. Adjust them with I, O, [ and ], then press Enter. Esc leaves the clip
as it was.

## Frame a clip

A clip can hold a framing, which shows part of the picture scaled up to fill a highlight. Each line a
fill makes from the clip starts with that framing. Framing in the editor works as it does on
Highlights (see Zoom in on part of the frame), on the selected clip, under **Framing** in the box
under the clip list. **Framing** is one row, such as "Framing · Full frame", with **Zoom** and the
presets. Click it to see the rest of the controls.

1. Select a clip, then press **Zoom**. The video pauses and shows a box at 1.5× over the whole
   picture. The box starts where the video's saved 1.5× is, or in the middle when it has none (see
   Save a zoom for the whole video).
2. Drag the box, drag a corner, scroll, or press + and −. **1.5×**, **2×**, and **3×** zoom it
   around its center, or put it where the video has that zoom saved.
3. Press **Done**, or play, to see the clip as the highlight will show it. Esc goes back to the whole
   picture.

**Move** moves the box from the clip's in to its out. The framing saves with the clip, and Cmd + Z
undoes it. The video shows the framing only while you frame the clip, so scrubbing and marking
always show the whole picture. A framed clip's row in the clip list shows its zoom, such as "2×".

The framing applies in highlights. Exports from the editor stay full frame. A line already on a timeline
keeps its own framing when you change the clip's, and **Reset to clip** on that line takes the
clip's framing again. **Copy framing** and **Paste framing** copy a framing from one clip to
another, or from a line on Highlights to a clip. See Copy a framing to many lines.

### Save a zoom for the whole video

One video file is one camera angle, so the box worth zooming to is the same for every clip in it.
Save the box once for each zoom, and the presets put it on any clip in that video.

1. Frame a clip with the box where you want it, at about 1.5×, 2×, or 3×. The readout must be
   within 0.1× of one of them.
2. Open **Framing**, then press **Set as this video's 1.5×** under the readout. The button names
   the zoom you are at.

After that, **1.5×** puts the saved box on any clip in the video, and on any line from it on
Highlights. **Zoom** starts there too. A preset with a saved box has a green dot, and its tooltip
says "1.5× · saved for this video". A clip that you don't zoom stays full frame until you press a
preset or **Zoom**. A preset with no saved box zooms around the box's center.

**Set** again replaces the saved box. To remove it, press that preset, then press **Clear** beside
"Saved as this video's 1.5×". Cmd + Z doesn't undo a save or a clear, because the box belongs to
the video and not to one clip. On Highlights, the same buttons sit under **Framing** beside the
player, and they save to the selected line's video.

Each file keeps its own boxes. A GoPro recording that splits into chapters needs a box saved in
each chapter.

## Export

On a session's page, press **Export all**, or check some clips and press **Export selected**. Files
go to `clips/<date>/` in your library, or `clips/<date>-<name>/` for a session you named, and are
named like `03-10-52-liam-to-tony-assist-score.mp4`: the clip's place in the session, its time,
its players, and its actions.

- **Copy** is the default. It keeps the original quality and takes about a second per clip. It
  cuts at the camera's keyframes, so a clip can start up to 2 seconds before your in point.
- **Exact** re-encodes the clip so it starts and ends on the frames you marked. A 5-second clip
  takes about 2 seconds.

Exporting a clip again replaces its earlier file.

An export is cut from the original, so a clip whose video is not on this disk can't be exported
until its file is back. **Export all** leaves those clips out.

## Make a highlight

A highlight is one video made from a set of clips, such as Thursday's run or every play Andrew
was tagged in. Open **Highlights** in the top bar. **Highlights** on a session, **Create
highlight** on the Clips tab, or **Create highlight** in the editor opens it with that session,
those players, and those play types already picked and the timeline already filled.

You make a highlight in three steps. Pick the clips, adjust the timeline, and render it.

### Pick the clips

1. Under **Fill**, pick a **Session**, a **Player**, or a **Play type**. A session chip shows
   its date and its gym, such as "Thu Jul 9 · Magnuson Rec Center". A group with nothing picked
   takes everything. A clip matches when one of its tags has a picked player and a picked play
   type, so Andrew and Steal finds Andrew's steals. The count and length beside **Fill timeline**
   follow your picks.
2. Pick an **Order**. It sorts by time, groups by player, or shuffles. A shuffle keeps its order
   until the clips change.
3. Press **Fill timeline**. The page saves a draft whose timeline holds the matching clips, each
   padded by the timeline's **Padding** and framed as its clip is, and **Fill** folds into one line,
   such as "Thursday, July 9 · Liam · Score · 12 clips". To change the picks, click that line, then
   press **Fill timeline** again. If you changed the timeline by hand, the page asks first, because
   filling again puts every line back to what the picks give.

### Adjust the timeline

The player plays the timeline from the proxies, opening title included. Press Space or click
the picture to play or pause. A song plays under the clips where the rendered highlight will have
it, at the volumes set under **Music**.

Under the player, the timeline has two lanes. The top lane is a time ruler. Press or drag anywhere
on it to scrub through the highlight, and hover it to see the time under the pointer. The lane
below shows each clip as a block as wide as it is long. A clip on the timeline is a line. Changing
a line never changes its clip, and changing the clip in the editor later never changes the line.
Click a line to select it. With a song, a third lane under the lines holds it (see Slide the song).

**Padding**, in the timeline's header, sets how long each line runs before and after its clip's
in and out. A new highlight pads 1 second before and half a second after, which leaves room for the cut
and the music. Each press of − or + pads every line again from its clip, so a line you trimmed by
hand goes back to its clip with the new padding, and the header says so. Cmd+Z undoes it. An
action with its own padding keeps it. **Free throw** starts with half a second before and a quarter
second after, so a free throw stays tight. To give an action its own padding, or take it away,
fill in or clear **Highlight padding** on the **Players** page. When a clip's actions have different
paddings, each side takes the shortest. A rendered highlight shows its padding and can't change it.

- Drag either end of the selected line to trim it. The player shows the frame under the handle.
- Drag a line left or right to move it, or press ‹ or › in its panel.
- The panel under the timeline shows the line's start and end with −0.5 s, −1 f, +1 f, and
  +0.5 s buttons. **Reset to clip** puts the line back to the clip with its padding and its
  framing, **Remove** takes it off the timeline, and **Open video** opens the editor at the clip.
- The panel also shows the clip's tags. Tag the clip as you would in the editor. Press an action
  key, type a name, and press Enter. The tags belong to the clip, so the editor shows them too.

These keys work while the timeline has focus:

| Key | Does |
|---|---|
| Space | Play or pause |
| ← and → | Step one frame, or nudge the selected song a tenth of a second |
| Shift+← and Shift+→ | Step one second, or nudge the selected song a second |
| [ and ] | Set the selected line's start or end to the playhead |
| Delete | Remove the selected lines |
| S, A, F, and the other action keys | Tag the selected line's clip |
| Cmd+A | Select every line |
| Cmd+C and Cmd+V | Copy the selected line's framing, and paste it on every selected line |
| Esc | Stop framing, or deselect the song or the lines |
| Cmd+Z and Cmd+Shift+Z | Undo and redo |

The draft saves each change a moment after you make it, while "Saving" shows beside the timeline.
If you delete a clip that is on a draft's timeline, its line goes with it, and the timeline says
so.

### Slide the song

With a song picked under **Music**, the lane under the lines shows it as a bar named for the song,
from where it starts for as long as it plays. Fainter bars after it show where it loops. Slide the
song to line a beat up with a cut.

- Drag the bar left or right. Its start snaps to the highlight's start and to the start of each
  line. Hold Alt to slide it without the snap. The bar says where the song starts, such as
  "at 0:03.0".
- Drag it left past the start to open the highlight partway into the song. The bar shows ◂ and
  says how far in, such as "from 0:12.0 in".
- Click the bar to select it, then press ← or → to nudge it a tenth of a second, or a second with
  Shift. Esc deselects it.

Each drag and each nudge is one step for Cmd+Z. A rendered highlight shows its song's lane and
can't change it.

### Zoom in on part of the frame

A line can show part of the picture, such as the scoreboard, scaled up to fill the highlight. A line
starts with its clip's framing (see Frame a clip) and keeps its own after that, so one clip can be
framed two ways in two highlights. **Framing**, beside the player, shows the selected line's framing.

1. Select a line, then press **Zoom**. The player shows the whole picture with a box at 1.5× over
   it, and darkens the rest. The highlight will show what is inside the box.
2. Drag inside the box to move it, or drag a corner to resize it. Scroll, or press + and −, to
   zoom in steps of 0.1×. Double-click a spot to center the box there. **1.5×**, **2×**, and
   **3×** zoom the box around its center, or put it where the line's video has that zoom saved
   (see Save a zoom for the whole video).
3. Press **Done**, press Esc, or play to see the result. **Adjust** shows the box again.

The box keeps the highlight's shape and zooms from 1× to 4×. The readout, such as "2.0× · 540 p",
gives the zoom and how many of the video's rows the box covers. The highlight is 1080p, so under 720
rows the readout turns amber and says "soft". On 1080p footage that is any zoom past 1.5×. The
player plays the 720p proxies, so a zoom looks softer there than in the highlight.

**Hold** keeps one box for the whole line. **Move** moves the box from the line's start to its
end, for a slow push-in or a pan that follows a drive. **Start** and **End** pick the end you
place, and the player jumps to it. Scrub between them to watch the box move. **Copy start to
end** gives the end the start's box, and **Swap** trades them.

**Full frame** takes the zoom off. The timeline marks each zoomed line with its zoom, such as
"2×" or "1.5→2×". Undo covers framing like any other change.

### Copy a framing to many lines

To frame a run of lines the same way, such as zooming each one in on the scoreboard:

1. Select a line framed the way you want, and press **Copy framing** under **Framing**, or Cmd+C.
2. Select the lines to frame. Shift-click selects every line from the one you clicked last,
   Cmd-click adds or removes one line, and Cmd+A selects them all.
3. Press **Paste framing**, or Cmd+V.

Every selected line takes the framing in one step, and one Cmd+Z undoes the whole paste. A pasted
Move keeps its start and end boxes, which run from each line's start to its end. **Apply to all
lines** puts the selected line's framing on every line. A copy of a full-frame line pastes Full
frame, which takes the zoom off every selected line.

With several lines selected, the panel under the timeline shows the first one and how many are
selected, and **Remove** takes them all off. Trims, nudges, and tags work on one line at a time.
The copied framing stays while the window is open, so **Paste framing** in the editor puts it on a
clip as well.

### Render it

1. The highlight opens with its name over the first line's first frame, framed as that line is, held on
   a darkened picture for 2 seconds, and then it fades into the line. Under **Options**, **Title**
   sets how long it holds: Off, 1.5, 2, or 3 seconds.
2. Pick a song under **Music** if you want one.
3. Give the highlight a **Name**, or keep the suggested one, and press **Render**. The name also names
   the file and the YouTube video.

The highlight renders the timeline as you left it, in the background, line by line, and plays on the
page when it is ready. On an M1 Pro it renders about 4.5 times faster than it plays, so a
2-minute highlight takes about 30 seconds. It is saved as `reels/<title>-<date>.mp4` in your library,
1080p at 30 frames a second. Apart from the opening title, nothing is drawn on the clips. Set
**Audio** to **None** before you render to leave the clips' own sound out. Footage shot at 60
frames a second plays at 30 in a highlight.

A highlight renders from the originals. If a line's video is not on this disk, its block on the
timeline says "offline", **Render** is off, and the page names the files to put back. Put them back
anywhere under `raw/` and press **Rescan** there. See Free up space.

A rendered highlight never changes. **Edit a copy** makes a new draft from its timeline and options,
named "<name> 2". **New highlight** clears the page to start fresh. The **Highlights** list shows drafts
first, with **Open** and **Discard**, then each rendered highlight with **Play**, **Edit a copy**,
**Reveal**, **Upload to YouTube**, and **Delete**. Deleting a highlight deletes its file too. A video
already on YouTube stays there.

## Free up space

The originals in `raw/` take most of a library's space. **Settings** shows what `raw/`, `proxy/`,
`reels/`, `thumbs/`, and everything else take, and the free space on the disk. clipper needs a
video's original only to render a highlight and to export a clip. The editor, the Clips page, and
the Highlights player play the proxy.

To free space after you render:

1. In Finder, delete the videos' files from `raw/`. Don't press **Delete** in clipper, which deletes
   the video's clips and tags too.
2. Open the Videos page. Each of those videos stays, faded, and reads "not on this disk". Its clips,
   tags, and timelines stay, and it still opens in the editor.

To put a video back, copy its file anywhere under `raw/`, in any subfolder, or drop it on the Import
page. Then open the Videos page, or press **Rescan** in Settings or on the Highlights page. The video
comes back with its clips, and nothing encodes again. A file of another size comes back too if its
length is within 0.1 seconds of the original's, as a re-export of the same recording is. clipper
skips any other file with that name.

Keep `proxy/`. A deleted proxy encodes again from its original, so a video with neither can't play.

## Add a song

A highlight can play a song under its clips. The song starts with the highlight until you slide it
on the timeline (see Slide the song). It starts again if it ends first, and fades out over the
highlight's last 2 seconds.

1. Under **Music** on the Highlights page, press **Add a song** and choose a file, or drop the file
   on **Music**. clipper copies it into the library's `music/` folder. You can also put files
   in that folder yourself. **Settings** shows the folder with **Reveal in Finder**.

   Or paste a YouTube link in **YouTube URL** and press **Download**. clipper saves the video's
   sound in `music/` as an `.m4a` named for the video and picks it. The first download takes a
   few seconds longer while clipper gets yt-dlp, the tool that does it. A video whose song is
   already in `music/` is picked without downloading again. **Stop** cancels a download.
2. Pick the song in the list. ▶ plays it so you can check it.
3. Set the two volumes. **Music** is the song. **Original** is the clips' own sound under it, 35% at
   first so the squeaks and the calls stay.
4. Play the highlight to hear them together, and slide the song on the timeline to put a beat on
   a cut.
5. Press **Render**.

clipper takes `.mp3`, `.m4a`, `.wav`, and `.aac` files. Pick **None** to take the song off.

When YouTube changes something and downloads start failing, clipper gets the newest yt-dlp and
tries once more by itself. YouTube may claim or mute a highlight you upload there if its song is someone
else's music.

## Upload to YouTube

clipper uploads a highlight to your own YouTube channel. Each Mac connects its own Google account once,
which takes about ten minutes. Open **Settings**, and follow the steps under **YouTube**:

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate), create a project,
   such as "clipper".
2. Enable the [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
   for it.
3. Set up the [OAuth consent screen](https://console.cloud.google.com/apis/credentials/consent)
   with user type External and publishing status Testing. Add each Google account that will
   upload as a test user.
4. In [Credentials](https://console.cloud.google.com/apis/credentials), create an OAuth client ID
   of type **Desktop app**.
5. Paste its client ID and client secret into Settings, and press **Save**.
6. Press **Connect**, sign in with one of the test accounts, and allow clipper to upload videos and
   see your channel. Settings then says "Connected as" your channel.

To upload, press **Upload to YouTube** on a rendered highlight in the **Highlights** list. Check
the title, the description, which names the highlight's sessions and players, and the privacy,
which is **Unlisted** unless you change it. Then press **Upload**. The row shows the progress, then the video's link,
the day it went up, and its privacy on YouTube. If the upload fails, the row says why, and the
highlight's file stays in the `reels/` folder.

Some limits come from Google:

- YouTube keeps every upload from an unverified Google Cloud project private until Google reviews
  the project. clipper asks for the privacy you pick and shows what YouTube set. If a video comes
  back private, change it in YouTube Studio.
- While the consent screen is in Testing, Google ends the sign-in after 7 days. When an upload
  says the sign-in expired, press **Connect** again in Settings.
- Each project gets 10,000 quota units a day, which covers about six uploads.

clipper keeps the client ID, the secret, and the sign-in in its settings file,
`~/Library/Application Support/clipper/settings.json`, readable only by you. **Disconnect** revokes
clipper's access at Google and forgets the sign-in.
