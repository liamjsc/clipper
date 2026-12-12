-- Written by hand. openLibrary runs migrations with foreign keys off, because drizzle runs them in
-- one transaction where PRAGMA foreign_keys does nothing, and dropping games or players with
-- foreign keys on would delete clips or clear every tag's player.
CREATE TABLE `actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`label` text NOT NULL,
	`sort` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `actions_key_unique` ON `actions` (`key`);--> statement-breakpoint
INSERT INTO `actions` (`key`, `label`, `sort`) VALUES
	('s', 'Score', 1),
	('a', 'Assist', 2),
	('b', 'Block', 3),
	('t', 'Steal', 4),
	('r', 'Rebound', 5),
	('v', 'Turnover', 6),
	('m', 'Move', 7);--> statement-breakpoint
DELETE FROM `clip_tags` WHERE `action` = 'foul';--> statement-breakpoint
CREATE TABLE `__new_clip_tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`clip_id` integer NOT NULL,
	`action_id` integer NOT NULL,
	`player_id` integer,
	`points` integer,
	FOREIGN KEY (`clip_id`) REFERENCES `clips`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`action_id`) REFERENCES `actions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
-- An action with no match leaves action_id null, which fails the migration rather than dropping the tag.
INSERT INTO `__new_clip_tags` (`id`, `clip_id`, `action_id`, `player_id`, `points`)
SELECT t.`id`, t.`clip_id`, a.`id`, t.`player_id`, t.`points`
FROM `clip_tags` t
LEFT JOIN `actions` a ON a.`key` = CASE t.`action`
	WHEN 'score' THEN 's'
	WHEN 'assist' THEN 'a'
	WHEN 'block' THEN 'b'
	WHEN 'steal' THEN 't'
	WHEN 'rebound' THEN 'r'
	WHEN 'turnover' THEN 'v'
	WHEN 'other' THEN 'm'
END;--> statement-breakpoint
DROP TABLE `clip_tags`;--> statement-breakpoint
ALTER TABLE `__new_clip_tags` RENAME TO `clip_tags`;--> statement-breakpoint
CREATE TABLE `__new_players` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`hotkey` text
);
--> statement-breakpoint
INSERT INTO `__new_players` (`id`, `name`, `hotkey`) SELECT `id`, `name`, `hotkey` FROM `players`;--> statement-breakpoint
DROP TABLE `players`;--> statement-breakpoint
ALTER TABLE `__new_players` RENAME TO `players`;--> statement-breakpoint
CREATE UNIQUE INDEX `players_hotkey_unique` ON `players` (`hotkey`);--> statement-breakpoint
CREATE TABLE `__new_games` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`name` text NOT NULL,
	`gym_id` integer,
	`notes` text,
	FOREIGN KEY (`gym_id`) REFERENCES `gyms`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_games` (`id`, `date`, `name`, `gym_id`, `notes`) SELECT `id`, `date`, `name`, `gym_id`, `notes` FROM `games`;--> statement-breakpoint
DROP TABLE `games`;--> statement-breakpoint
ALTER TABLE `__new_games` RENAME TO `games`;--> statement-breakpoint
DROP TABLE `teams`;
