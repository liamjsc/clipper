import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { parseTag, readJson } from '$lib/server/body';
import { actions, clips, clipTags, db, players } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const clip = db().select({ id: clips.id }).from(clips).where(eq(clips.id, Number(params.id))).get();
	if (!clip) error(404, 'No such clip');
	const { id, ...tag } = parseTag(await readJson(request));
	if (id && db().select({ id: clipTags.id }).from(clipTags).where(eq(clipTags.id, id)).get()) error(409, 'That tag already exists');
	if (!db().select({ id: actions.id }).from(actions).where(eq(actions.id, tag.actionId)).get()) error(400, 'No such action');
	if (tag.playerId && !db().select({ id: players.id }).from(players).where(eq(players.id, tag.playerId)).get()) {
		error(404, 'No such player');
	}
	return json(db().insert(clipTags).values({ id: id ?? undefined, clipId: clip.id, ...tag }).returning().get(), { status: 201 });
};
