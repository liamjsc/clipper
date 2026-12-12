-- Written by hand. Reels gain an opening title, a music track, and a YouTube upload. Every column is
-- added to `reels` with ALTER TABLE, so no table is rebuilt and no other row changes. openLibrary
-- still backs the database up first, runs this with foreign keys off, and checks references after.
--
-- `title_s` is how long the opening title holds (0 is none). `music_path` is a file name in the
-- library's music/ folder. `original_gain` is the clips' own sound under the music, and stays 1
-- without music. `youtube_privacy` is what the next upload asks for, then what YouTube set.
ALTER TABLE `reels` ADD `title_s` real DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE `reels` ADD `music_path` text;--> statement-breakpoint
ALTER TABLE `reels` ADD `music_gain` real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `reels` ADD `original_gain` real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `reels` ADD `youtube_id` text;--> statement-breakpoint
ALTER TABLE `reels` ADD `youtube_privacy` text DEFAULT 'unlisted' NOT NULL;--> statement-breakpoint
ALTER TABLE `reels` ADD `youtube_uploaded_at` text;
