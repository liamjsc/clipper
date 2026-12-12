import { error, json } from '@sveltejs/kit';
import { parseReelSpec } from '$lib/reels';
import { readJson } from '$lib/server/body';
import { pump } from '$lib/server/jobs';
import { liveReels, queueReel } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/** Every reel, with the running render's progress and each upload's state. */
export const GET: RequestHandler = () => json(liveReels());

/** Saves a new reel from `{ name, ...spec }` and queues its render. */
export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	const spec = parseReelSpec(body);
	if ('error' in spec) error(400, spec.error);
	const queued = await queueReel(String(body.name ?? ''), spec);
	if ('error' in queued) error(queued.status, queued.error);
	pump();
	return json(queued, { status: 201 });
};
