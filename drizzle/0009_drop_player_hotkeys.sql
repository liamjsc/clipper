-- drizzle-kit's SQL, with this comment added. Players lose their digit hotkeys, since typing a name
-- picks the player. SQLite drops the column in place, so no table is rebuilt, every player keeps
-- its id, and clip_tags' reference to players doesn't change. The unique index goes first, because
-- SQLite won't drop an indexed column.
DROP INDEX `players_hotkey_unique`;--> statement-breakpoint
ALTER TABLE `players` DROP COLUMN `hotkey`;
