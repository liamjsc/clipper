import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { optionalId, readJson } from '$lib/server/body';
import { clipTags, db, players } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

function find(id: string) {
	const tag = db().select().from(clipTags).where(eq(clipTags.id, Number(id))).get();
	if (!tag) error(404, 'No such tag');
	return tag;
}

export const PATCH: RequestHandler = async ({ params, request }) => {
	const tag = find(params.id);
	const playerId = optionalId((await readJson(request)).playerId);
	if (playerId && !db().select({ id: players.id }).from(players).where(eq(players.id, playerId)).get()) {
		error(404, 'No such player');
	}
	return json(db().update(clipTags).set({ playerId }).where(eq(clipTags.id, tag.id)).returning().get());
};

export const DELETE: RequestHandler = ({ params }) => {
	db().delete(clipTags).where(eq(clipTags.id, find(params.id).id)).run();
	return new Response(null, { status: 204 });
};
