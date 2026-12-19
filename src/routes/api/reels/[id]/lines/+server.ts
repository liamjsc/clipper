import { error, json } from '@sveltejs/kit';
import { findReel, lineSources, saveLines } from '$lib/server/reels';
import { parseLines } from '$lib/timeline';
import type { RequestHandler } from './$types';

/**
 * Replaces a draft's lines with the list in the body, each `{ clipId, inS, outS, crop }`. A line
 * whose clip was deleted is dropped. Returns the lines saved and how many were dropped.
 */
export const PUT: RequestHandler = async ({ params, request }) => {
	const reel = findReel(params.id, true);
	const body: unknown = await request.json().catch(() => null);
	const ids = Array.isArray(body) ? body.map((l) => Number(l?.clipId)).filter((n) => Number.isInteger(n)) : [];
	const sources = lineSources(ids);
	const parsed = parseLines(body, (id) => sources.get(id));
	if ('error' in parsed) error(400, parsed.error);
	saveLines(reel.id, parsed.lines);
	return json(parsed);
};
