-- Hand-written. 0007 gave every reel `title_s` 2, so the Highlights preview showed a 2 s title on
-- reels whose files have none: those rendered after the simplify job dropped title cards
-- (d7f9b3f, 2026-12-12 18:39:44 UTC) and before the publish job's titles shipped that evening.
-- Those reels say 0 now. Reels rendered before that window open with the old title card.
UPDATE `reels` SET `title_s` = 0 WHERE `status` = 'ready' AND `rendered_at` >= '2026-12-12T18:39:44Z' AND `rendered_at` < '2026-12-12T20:00:00Z';
