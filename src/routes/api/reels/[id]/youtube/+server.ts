import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { readJson } from '$lib/server/body';
import { db, reels } from '$lib/server/db/index';
import { queueUpload, stopUpload } from '$lib/server/jobs';
import { connection, uploadDefaults } from '$lib/server/youtube';
import { parseUpload } from '$lib/youtube';
import type { RequestHandler } from './$types';

/** What the Upload dialog starts with: title, generated description, and privacy. */
export const GET: RequestHandler = ({ params }) => {
	const defaults = uploadDefaults(Number(params.id));
	if (!defaults) error(404, 'No such reel');
	return json(defaults);
};

/** Queues the reel's upload with `{ title, description, privacy }`. */
export const POST: RequestHandler = async ({ params, request }) => {
	const id = Number(params.id);
	const meta = parseUpload(await readJson(request));
	if ('error' in meta) error(400, meta.error);
	if (connection().kind !== 'connected') error(409, 'Connect YouTube in Settings first.');
	const reel = db().select({ status: reels.status, path: reels.path }).from(reels).where(eq(reels.id, id)).get();
	if (!reel) error(404, 'No such reel');
	if (reel.status !== 'ready' || !reel.path) error(409, 'Render the highlight before uploading it.');
	db().update(reels).set({ youtubePrivacy: meta.privacy }).where(eq(reels.id, id)).run();
	queueUpload(id, meta);
	return json({ queued: true }, { status: 202 });
};

/** Stops the reel's upload. */
export const DELETE: RequestHandler = async ({ params }) => {
	await stopUpload(Number(params.id));
	return new Response(null, { status: 204 });
};
