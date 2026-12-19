import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import { parseReelSpec, reelSpecOf } from '$lib/reels';
import { readJson } from '$lib/server/body';
import { db, reels } from '$lib/server/db/index';
import { stopReel, stopUpload } from '$lib/server/jobs';
import { library } from '$lib/server/library';
import { findReel, reelWithLines, updateDraft } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/** The reel with its lines. */
export const GET: RequestHandler = ({ params }) => json(findReel(params.id));

/** Changes a draft's name and render options: `name`, `titleS`, `audio`, `musicPath`, `musicGain`, `originalGain`, `musicStartS`. Fields left out keep their values. */
export const PATCH: RequestHandler = async ({ params, request }) => {
	const reel = findReel(params.id, true);
	const body = await readJson(request);
	const spec = parseReelSpec({ ...reelSpecOf(reel), ...body });
	if ('error' in spec) error(400, spec.error);
	updateDraft(reel.id, 'name' in body ? String(body.name ?? '') : reel.name, spec);
	return json(reelWithLines(reel.id));
};

/** Deletes the reel and its file, or discards a draft. The row goes first, so a render it stops has nothing to requeue. A video already on YouTube stays there. */
export const DELETE: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	const reel = db().select().from(reels).where(eq(reels.id, id)).get();
	if (!reel) error(404, 'No such reel');
	db().delete(reels).where(eq(reels.id, id)).run();
	await Promise.all([stopReel(id), stopUpload(id)]);
	if (reel.path?.startsWith(library().reels + '/')) await rm(reel.path, { force: true });
	return new Response(null, { status: 204 });
};
