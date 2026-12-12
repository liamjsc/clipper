import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { ACTIONS, type Action } from '$lib/domain';
import { readJson } from '$lib/server/body';
import { clips, clipTags, db } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const clip = db().select({ id: clips.id }).from(clips).where(eq(clips.id, Number(params.id))).get();
	if (!clip) error(404, 'No such clip');
	const { action } = await readJson(request);
	if (!ACTIONS.includes(action as Action)) error(400, 'Unknown action');
	const tag = db().insert(clipTags).values({ clipId: clip.id, action: action as Action }).returning().get();
	return json(tag, { status: 201 });
};
