import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db, players, type Player } from './db/index.ts';

export type PlayerInput = { name: string };

export function parsePlayer(raw: Record<string, unknown>): PlayerInput {
	const name = String(raw.name ?? '').trim();
	if (!name) error(400, 'A player needs a name');
	return { name };
}

/** Updates player `id`, or adds a player (as `newId` when given). */
export function savePlayer(input: PlayerInput, id?: number, newId?: number): Player {
	return id
		? db().update(players).set(input).where(eq(players.id, id)).returning().get()
		: db().insert(players).values({ id: newId, ...input }).returning().get();
}
