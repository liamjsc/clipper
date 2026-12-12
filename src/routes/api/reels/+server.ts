import { error, json } from '@sveltejs/kit';
import { parseReelSpec } from '$lib/reels';
import { readJson } from '$lib/server/body';
import { pump, running } from '$lib/server/jobs';
import { listReels, queueReel } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/** Every reel, with the running render's live progress and the part it is on. */
export const GET: RequestHandler = () => {
	const now = running();
	return json(
		listReels().map((r) =>
			now?.kind === 'reel' && now.id === r.id ? { ...r, status: 'rendering' as const, progress: now.fraction, part: now.part, parts: now.parts } : r
		)
	);
};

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
