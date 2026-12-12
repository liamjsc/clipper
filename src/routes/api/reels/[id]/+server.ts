import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import { parseReelSpec } from '$lib/reels';
import { readJson } from '$lib/server/body';
import { db, reels } from '$lib/server/db/index';
import { pump, stopReel, stopUpload } from '$lib/server/jobs';
import { library } from '$lib/server/library';
import { queueReel } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/** Re-render: saves `{ name, ...spec }` over the reel, takes a fresh snapshot, and renders it again. An upload of the old file stops. */
export const POST: RequestHandler = async ({ params, request }) => {
	const body = await readJson(request);
	const spec = parseReelSpec(body);
	if ('error' in spec) error(400, spec.error);
	const id = Number(params.id);
	const queued = await queueReel(String(body.name ?? ''), spec, id);
	if ('error' in queued) error(queued.status, queued.error);
	await Promise.all([stopReel(id), stopUpload(id)]);
	pump();
	return json(queued);
};

/** Deletes the reel and its file. The row goes first, so a render it stops has nothing to requeue. A video already on YouTube stays there. */
export const DELETE: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	const reel = db().select().from(reels).where(eq(reels.id, id)).get();
	if (!reel) error(404, 'No such reel');
	db().delete(reels).where(eq(reels.id, id)).run();
	await Promise.all([stopReel(id), stopUpload(id)]);
	if (reel.path?.startsWith(library().reels + '/')) await rm(reel.path, { force: true });
	return new Response(null, { status: 204 });
};
