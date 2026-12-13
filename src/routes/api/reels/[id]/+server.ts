import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import { db, reels } from '$lib/server/db/index';
import { stopReel, stopUpload } from '$lib/server/jobs';
import { library } from '$lib/server/library';
import type { RequestHandler } from './$types';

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
