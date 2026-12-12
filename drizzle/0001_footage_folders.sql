CREATE TABLE `folders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`path` text NOT NULL,
	`added_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `folders_path_unique` ON `folders` (`path`);--> statement-breakpoint
ALTER TABLE `sources` ADD `folder_id` integer REFERENCES folders(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `sources` ADD `missing` text;