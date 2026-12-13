# Install clipper on a Mac

clipper is an app for cutting basketball videos into clips and highlight reels. Installing it takes
about five minutes. You need a Mac with macOS 13 Ventura or later. You won't need Terminal.

## 1. Get the right file

There are two files, one for each kind of Mac. To see which kind you have, click the Apple menu
in the top-left corner of the screen and choose **About This Mac**.

- If it shows **Chip** and something like **Apple M1** or **Apple M3**, you need the file ending in
  **arm64.dmg**, such as `clipper-0.1.0-arm64.dmg`.
- If it shows **Processor** and the word **Intel**, you need the file ending in **x64.dmg**.

Liam sends you the file, or a link to it. If your GitHub account has access to clipper, you can
also download it yourself from the
[releases page](https://github.com/liamjsc/clipper/releases). It usually lands in your
**Downloads** folder.

## 2. Put clipper in Applications

1. Double-click the file. A window opens with the clipper icon and an **Applications** folder.
2. Drag the clipper icon onto the **Applications** folder.
3. Close the window. In the sidebar of any Finder window, click the eject button ⏏ next to
   **clipper**.

You can now move the file you downloaded to the Trash.

## 3. Open clipper the first time

macOS checks every app that comes from the internet. clipper isn't registered with Apple yet, so
macOS stops it the first time, and you allow it once. The words on screen differ a little between
macOS versions.

1. Open your **Applications** folder (in Finder, choose **Go** > **Applications**) and
   double-click **clipper**.
2. A box says that Apple could not check "clipper" for malicious software. Click **Done**. Don't
   click **Move to Trash**.
3. Click the Apple menu and choose **System Settings**. Click **Privacy & Security** in the
   sidebar, then scroll down to the **Security** section. It says "clipper" was blocked. Click
   **Open Anyway** next to it. If the button isn't there, do step 1 again. It shows for about an
   hour after macOS stops clipper.
4. Type the password you use to log in to your Mac, or use Touch ID.
5. A box asks again whether you want to open clipper. Click **Open Anyway** (or **Open**).

clipper opens a window showing **Videos**. From now on it opens with a double-click like any other
app. To keep it in the Dock, right-click its icon in the Dock while it's open and choose
**Options** > **Keep in Dock**.

## 4. Where your videos go

clipper keeps everything in one folder called **Clipper**, in your home folder. To find it in
Finder, choose **Go** > **Home**.

- To bring videos in, click **Import videos**, then drag the videos from Finder or straight from
  the camera's SD card onto the window. clipper copies each one into **Clipper**. Once every video
  says **Added**, you can eject the card.
- Clips you export go into **Clipper** > **clips**. Highlight videos go into **Clipper** > **reels**.
- **Settings**, in the bar at the top of clipper, shows each of these folders. **Reveal in
  Finder** opens one.
- To back up everything, back up the whole **Clipper** folder.

Closing clipper's window quits clipper, so leave it open until every imported video says
**Added**. Videos it was still getting ready for scrubbing finish the next time you open it.

## 5. Update clipper

1. In clipper, click **Settings** and scroll to **Updates** at the bottom. It shows the version
   you have.
2. Click **Check for updates**. If it says a newer version is out, click **Download it**. If it
   can't check, ask Liam for the new file.
3. Quit clipper by closing its window.
4. Do step 2 of this guide with the new file. When Finder says an item named "clipper" already
   exists, click **Replace**.
5. Open clipper. If macOS stops it again, do step 3 of this guide once more.

Your videos, clips, and tags stay where they are, because they live in the **Clipper** folder, not
in the app.
