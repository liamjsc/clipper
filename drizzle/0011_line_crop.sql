-- drizzle-kit's statement, which asked nothing. A timeline line's framing is JSON (`Crop` in
-- src/lib/crop.ts), or null for the full frame. No table is rebuilt and no other row changes.
ALTER TABLE `reel_clips` ADD `crop` text;
