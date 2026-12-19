-- drizzle-kit's statement, which asked nothing. A clip's framing is JSON (`Crop` in
-- src/lib/crop.ts), or null for the full frame. No table is rebuilt and no other row changes.
ALTER TABLE `clips` ADD `crop` text;
