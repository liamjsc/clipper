import { error, json } from '@sveltejs/kit';
import { parseReelSpec, reelSpecOf } from '$lib/reels';
import { readJson } from '$lib/server/body';
import { fillDraft, findReel, reelWithLines } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/** Fills a draft's lines again from `{ filter, order, padBeforeS, padAfterS }`, keeps those as its fill, and returns it. */
export const POST: RequestHandler = async ({ params, request }) => {
	const reel = findReel(params.id, true);
	const spec = parseReelSpec({ ...reelSpecOf(reel), ...(await readJson(request)) });
	if ('error' in spec) error(400, spec.error);
	await fillDraft(reel.id, spec);
	return json(reelWithLines(reel.id));
};
