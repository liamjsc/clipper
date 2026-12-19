-- drizzle-kit's statement, which asked nothing. A video's zoom defaults are JSON (`ZoomDefaults` in
-- src/lib/zoomDefaults.ts), or null when none is saved. No table is rebuilt and no other row changes.
ALTER TABLE `sources` ADD `zoom_defaults` text;
