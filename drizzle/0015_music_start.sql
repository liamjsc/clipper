-- drizzle-kit's statement, which asked nothing. The highlight time of the song's first sample, in
-- seconds: every reel starts at 0, where the song already began. No table is rebuilt and no other row changes.
ALTER TABLE `reels` ADD `music_start_s` real DEFAULT 0 NOT NULL;
