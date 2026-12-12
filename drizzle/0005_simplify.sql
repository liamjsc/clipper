-- Written by hand. Sessions become calendar days, file names become unique, and reels lose the
-- title card and captions. openLibrary runs migrations with foreign keys off, so rebuilding
-- sessions deletes no sources or clips.
--
-- A video's day is its local recording date, with the hours before 4 am counted toward the day
-- before, as sessionDate in src/lib/sessions.ts computes it.
CREATE TEMP TABLE `__source_days` AS
SELECT `id` AS `source_id`, `session_id` AS `old_id`, `recorded_at`, date(`recorded_at`, 'localtime', '-4 hours') AS `date`
FROM `sources`;
--> statement-breakpoint
-- One row per day, with the old session of its earliest video. Each old session's first day keeps
-- the old id, so reels and bookmarks that name it still find it. A later day gets a new id.
CREATE TEMP TABLE `__days` AS
SELECT `date`, `old_id`, row_number() OVER (PARTITION BY `old_id` ORDER BY `date`) = 1 AS `keeps_id`
FROM (
	SELECT `date`, `old_id`, row_number() OVER (PARTITION BY `date` ORDER BY `recorded_at`, `source_id`) AS `n`
	FROM `__source_days`
)
WHERE `n` = 1;
--> statement-breakpoint
CREATE TABLE `__new_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`gym_id` integer,
	`notes` text,
	FOREIGN KEY (`gym_id`) REFERENCES `gyms`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
-- A day takes the first gym set on any old session it draws videos from, and all of their notes.
-- A session with no videos has no day, so it goes.
INSERT INTO `__new_sessions` (`id`, `date`, `gym_id`, `notes`)
SELECT CASE WHEN d.`keeps_id` THEN d.`old_id` END, d.`date`,
	(SELECT s.`gym_id` FROM `__source_days` sd JOIN `sessions` s ON s.`id` = sd.`old_id`
		WHERE sd.`date` = d.`date` AND s.`gym_id` IS NOT NULL ORDER BY sd.`recorded_at` LIMIT 1),
	(SELECT group_concat(`notes`, char(10)) FROM (
		SELECT DISTINCT s.`notes` FROM `__source_days` sd JOIN `sessions` s ON s.`id` = sd.`old_id`
		WHERE sd.`date` = d.`date` AND s.`notes` IS NOT NULL))
FROM `__days` d
ORDER BY NOT d.`keeps_id`, d.`date`;
--> statement-breakpoint
CREATE TEMP TABLE `__session_map` AS
SELECT DISTINCT sd.`old_id`, n.`id` AS `new_id`
FROM `__source_days` sd JOIN `__new_sessions` n ON n.`date` = sd.`date`;
--> statement-breakpoint
UPDATE `sources` SET `session_id` = (
	SELECT n.`id` FROM `__source_days` sd JOIN `__new_sessions` n ON n.`date` = sd.`date` WHERE sd.`source_id` = `sources`.`id`
);
--> statement-breakpoint
UPDATE `clips` SET `session_id` = (SELECT `session_id` FROM `sources` WHERE `sources`.`id` = `clips`.`source_id`)
WHERE EXISTS (SELECT 1 FROM `sources` WHERE `sources`.`id` = `clips`.`source_id`);
--> statement-breakpoint
-- A reel's filter names sessions by id. Each old id becomes the days its videos fell on. A filter
-- whose sessions all had no videos keeps its ids, so it still matches nothing rather than everything.
UPDATE `reels` SET `filter` = json_set(`filter`, '$.sessionIds', json((
	SELECT json_group_array(DISTINCT m.`new_id`)
	FROM json_each(`reels`.`filter`, '$.sessionIds') j JOIN `__session_map` m ON m.`old_id` = j.`value`
)))
WHERE EXISTS (
	SELECT 1 FROM json_each(`reels`.`filter`, '$.sessionIds') j JOIN `__session_map` m ON m.`old_id` = j.`value`
);
--> statement-breakpoint
DROP TABLE `sessions`;--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_date_unique` ON `sessions` (`date`);--> statement-breakpoint
DROP TABLE `__source_days`;--> statement-breakpoint
DROP TABLE `__days`;--> statement-breakpoint
DROP TABLE `__session_map`;--> statement-breakpoint
-- A file name is a video's key. If two sources share one, as copies of a recording in two footage
-- folders do, the later ones get their id in the name ("GX010042 (12).MP4") so the index holds.
UPDATE `sources`
SET `file_name` = substr(`file_name`, 1, length(`file_name`) - 4) || ' (' || `id` || ')' || substr(`file_name`, -4)
WHERE EXISTS (SELECT 1 FROM `sources` o WHERE o.`file_name` = `sources`.`file_name` COLLATE NOCASE AND o.`id` < `sources`.`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_file_name_unique` ON `sources` ("file_name" COLLATE NOCASE);--> statement-breakpoint
ALTER TABLE `reels` DROP COLUMN `title_card`;--> statement-breakpoint
ALTER TABLE `reels` DROP COLUMN `captions`;
