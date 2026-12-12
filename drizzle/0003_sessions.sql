-- Written by hand. Games become sessions. openLibrary runs migrations with foreign keys off, so
-- dropping the old table deletes no clips. Renaming `games` first makes SQLite rewrite the foreign
-- keys in `sources` and `clips` to point at `sessions`.
ALTER TABLE `games` RENAME TO `sessions`;--> statement-breakpoint
ALTER TABLE `sources` RENAME COLUMN `game_id` TO `session_id`;--> statement-breakpoint
ALTER TABLE `clips` RENAME COLUMN `game_id` TO `session_id`;--> statement-breakpoint
CREATE TABLE `__new_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`starts_at` text NOT NULL,
	`gym_id` integer,
	`notes` text,
	FOREIGN KEY (`gym_id`) REFERENCES `gyms`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
-- starts_at is the earliest recording, or noon on the old date for a session with no videos. A
-- name still equal to the date was the old default, so it gets the new one ("Thursday night run",
-- as sessionName in src/lib/sessions.ts builds it). A name someone typed stays.
INSERT INTO `__new_sessions` (`id`, `name`, `starts_at`, `gym_id`, `notes`)
SELECT `id`,
	CASE WHEN `name` = `date` THEN
		CASE strftime('%w', `starts`, 'localtime')
			WHEN '0' THEN 'Sunday' WHEN '1' THEN 'Monday' WHEN '2' THEN 'Tuesday' WHEN '3' THEN 'Wednesday'
			WHEN '4' THEN 'Thursday' WHEN '5' THEN 'Friday' ELSE 'Saturday'
		END ||
		CASE
			WHEN CAST(strftime('%H', `starts`, 'localtime') AS integer) >= 18 THEN ' night run'
			WHEN CAST(strftime('%H', `starts`, 'localtime') AS integer) < 12 THEN ' morning run'
			ELSE ' afternoon run'
		END
	ELSE `name` END,
	`starts`, `gym_id`, `notes`
FROM (
	SELECT s.*, coalesce(
		(SELECT min(`recorded_at`) FROM `sources` WHERE `session_id` = s.`id`),
		strftime('%Y-%m-%dT%H:%M:%fZ', s.`date` || ' 12:00:00', 'utc')
	) AS `starts`
	FROM `sessions` s
);--> statement-breakpoint
DROP TABLE `sessions`;--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;
