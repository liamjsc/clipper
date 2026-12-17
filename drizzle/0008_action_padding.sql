-- Written by hand. The two ALTER TABLE statements are drizzle-kit's, and the snapshot is the one it
-- wrote. An action's own reel padding is null on a side that uses the reel's padding.
--
-- Free throw and Ball movement are added unless an action with that name exists, whatever the
-- case. Each takes its own letter (F, M) if free, else the first free letter of F W G H N P Q U X
-- Y Z, none of which the editor uses. A library with all of them taken gets no row, and the user
-- can add the action on the Players page. Each sorts after the current last action.
ALTER TABLE `actions` ADD `pad_before_s` real;--> statement-breakpoint
ALTER TABLE `actions` ADD `pad_after_s` real;--> statement-breakpoint
INSERT INTO `actions` (`key`, `label`, `sort`, `pad_before_s`, `pad_after_s`)
SELECT k.`column2`, 'Free throw', (SELECT coalesce(max(`sort`), 0) + 1 FROM `actions`), 0.5, 0.25
FROM (VALUES (0, 'f'), (1, 'w'), (2, 'g'), (3, 'h'), (4, 'n'), (5, 'p'), (6, 'q'), (7, 'u'), (8, 'x'), (9, 'y'), (10, 'z')) k
WHERE k.`column2` NOT IN (SELECT `key` FROM `actions`)
	AND NOT EXISTS (SELECT 1 FROM `actions` WHERE lower(trim(`label`)) = 'free throw')
ORDER BY k.`column1`
LIMIT 1;--> statement-breakpoint
INSERT INTO `actions` (`key`, `label`, `sort`, `pad_before_s`, `pad_after_s`)
SELECT k.`column2`, 'Ball movement', (SELECT coalesce(max(`sort`), 0) + 1 FROM `actions`), NULL, NULL
FROM (VALUES (0, 'm'), (1, 'f'), (2, 'w'), (3, 'g'), (4, 'h'), (5, 'n'), (6, 'p'), (7, 'q'), (8, 'u'), (9, 'x'), (10, 'y'), (11, 'z')) k
WHERE k.`column2` NOT IN (SELECT `key` FROM `actions`)
	AND NOT EXISTS (SELECT 1 FROM `actions` WHERE lower(trim(`label`)) = 'ball movement')
ORDER BY k.`column1`
LIMIT 1;
