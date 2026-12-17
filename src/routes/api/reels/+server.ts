import { error, json } from '@sveltejs/kit';
import { parseReelSpec } from '$lib/reels';
import { readJson } from '$lib/server/body';
import { createDraft, liveReels, reelWithLines } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/** Every reel, with the running render's progress and each upload's state. */
export const GET: RequestHandler = () => json(liveReels());

/** Saves a new draft from `{ name, ...spec }`, its lines filled from the clips the spec matches, and returns it. */
export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	const spec = parseReelSpec(body);
	if ('error' in spec) error(400, spec.error);
	const id = await createDraft(String(body.name ?? ''), spec);
	return json(reelWithLines(id), { status: 201 });
};
