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
	const body = await readJson(request);
	const patch: { points?: number | null; playerId?: number | null } = {};
	if ('points' in body) {
		if (body.points !== null && !(tag.action === 'score' && (body.points === 2 || body.points === 3))) {
			error(400, 'Points are 2 or 3, on a score');
		}
		patch.points = body.points as number | null;
	}
	if ('playerId' in body) {
		const playerId = optionalId(body.playerId);
		if (playerId && !db().select({ id: players.id }).from(players).where(eq(players.id, playerId)).get()) {
			error(404, 'No such player');
		}
		patch.playerId = playerId;
	}
	return json(db().update(clipTags).set(patch).where(eq(clipTags.id, tag.id)).returning().get());
};

export const DELETE: RequestHandler = ({ params }) => {
	db().delete(clipTags).where(eq(clipTags.id, find(params.id).id)).run();
	return new Response(null, { status: 204 });
};
