import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db, players } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

/** Undo of a quick-add. Tags that named the player keep their action and lose the player. */
export const DELETE: RequestHandler = ({ params }) => {
	const row = db().select({ id: players.id }).from(players).where(eq(players.id, Number(params.id))).get();
	if (!row) error(404, 'No such player');
	db().delete(players).where(eq(players.id, row.id)).run();
	return new Response(null, { status: 204 });
};
