CREATE TABLE `reels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`filter` text NOT NULL,
	`pad_before_s` real DEFAULT 1.5 NOT NULL,
	`pad_after_s` real DEFAULT 1.5 NOT NULL,
	`order` text DEFAULT 'time' NOT NULL,
	`title_card` integer DEFAULT 1 NOT NULL,
	`captions` integer DEFAULT 1 NOT NULL,
	`audio` text DEFAULT 'original' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`progress` real DEFAULT 0 NOT NULL,
	`path` text,
	`duration_s` real,
	`error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`rendered_at` text
);
--> statement-breakpoint
CREATE TABLE `reel_clips` (
	`reel_id` integer NOT NULL,
	`clip_id` integer NOT NULL,
	`position` integer NOT NULL,
	`in_s` real NOT NULL,
	`out_s` real NOT NULL,
	PRIMARY KEY(`reel_id`, `position`),
	FOREIGN KEY (`reel_id`) REFERENCES `reels`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`clip_id`) REFERENCES `clips`(`id`) ON UPDATE no action ON DELETE cascade
);
