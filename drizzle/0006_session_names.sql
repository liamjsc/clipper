-- Written by hand. A session's name comes back, null until someone types one. A null name shows the
-- date written out ("Thursday, July 9, 2026"), so it follows the date when the date is corrected.
-- Two sessions can share a date, for a second run on one day.
ALTER TABLE `sessions` ADD `name` text;--> statement-breakpoint
DROP INDEX `sessions_date_unique`;
