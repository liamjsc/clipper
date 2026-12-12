import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { optionalId, readJson } from '$lib/server/body';
import { db, players } from '$lib/server/db/index';
import { parsePlayer, savePlayer } from '$lib/server/players';
import type { RequestHandler } from './$types';

/** Adds a player. Redo restores a quick-added player by sending its old id. */
export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	const id = optionalId(body.id);
	if (id && db().select({ id: players.id }).from(players).where(eq(players.id, id)).get()) error(409, 'That player already exists');
	return json(savePlayer(parsePlayer(body), undefined, id ?? undefined), { status: 201 });
};
