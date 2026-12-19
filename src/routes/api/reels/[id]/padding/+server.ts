import { error, json } from '@sveltejs/kit';
import { parsePadding } from '$lib/reels';
import { readJson } from '$lib/server/body';
import { findReel, repadDraft, reelWithLines } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/**
 * Saves a draft's `{ padBeforeS, padAfterS }` and pads every line again from its clip, replacing
 * hand trims. Returns the reel with its lines.
 */
export const PUT: RequestHandler = async ({ params, request }) => {
	const reel = findReel(params.id, true);
	const padding = parsePadding(await readJson(request), reel);
	if ('error' in padding) error(400, padding.error);
	await repadDraft(reel.id, padding);
	return json(reelWithLines(reel.id));
};
