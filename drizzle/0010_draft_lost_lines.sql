-- drizzle-kit's statement, which asked nothing. A draft reel's lines are reel_clips rows, which
-- go with their clip when it is deleted. `lost_lines` counts them so the timeline can say so, and
-- saving the lines sets it back to 0. No table is rebuilt and no other row changes.
ALTER TABLE `reels` ADD `lost_lines` integer DEFAULT 0 NOT NULL;
