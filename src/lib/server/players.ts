import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { PLAYER_HOTKEYS } from '../domain.ts';
import { db, players, type Player } from './db/index.ts';

export type PlayerInput = { name: string; number: string | null; teamId: number | null; hotkey: string | null };

export function parsePlayer(raw: Record<string, unknown>): PlayerInput {
	const name = String(raw.name ?? '').trim();
	if (!name) error(400, 'A player needs a name');
	const number = String(raw.number ?? '').trim() || null;
	const hotkey = String(raw.hotkey ?? '').trim() || null;
	if (hotkey && !(PLAYER_HOTKEYS as readonly string[]).includes(hotkey)) error(400, 'Hotkeys are the digits 0 to 9');
	const teamId = raw.teamId ? Number(raw.teamId) : null;
	return { name, number, teamId: Number.isInteger(teamId) && teamId! > 0 ? teamId : null, hotkey };
}

/** Saves a player. A hotkey already held by someone else moves to this player. */
export function savePlayer(input: PlayerInput, id?: number): Player {
	return db().transaction((tx) => {
		if (input.hotkey) tx.update(players).set({ hotkey: null }).where(eq(players.hotkey, input.hotkey)).run();
		return id
			? tx.update(players).set(input).where(eq(players.id, id)).returning().get()
			: tx.insert(players).values(input).returning().get();
	});
}
