import { error, fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { clips, db, exports, games, gyms, teams } from '$lib/server/db/index';
import { exportFolder } from '$lib/exportName';
import { library } from '$lib/server/library';
import { gameClips, gameSources } from '$lib/server/queries';
import { join } from 'node:path';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const game = db().select().from(games).where(eq(games.id, Number(params.id))).get();
	if (!game) error(404, 'No such game');
	const sources = gameSources(game.id);
	return {
		game,
		sources,
		clips: gameClips(game.id, sources.map((s) => s.id)),
		exports: db()
			.select({ id: exports.id, clipId: exports.clipId, path: exports.path, mode: exports.mode, createdAt: exports.createdAt })
			.from(exports)
			.innerJoin(clips, eq(clips.id, exports.clipId))
			.where(eq(clips.gameId, game.id))
			.all(),
		folder: join(library().clips, exportFolder(game)),
		teams: db().select().from(teams).orderBy(asc(teams.name)).all(),
		gyms: db().select().from(gyms).orderBy(asc(gyms.name)).all()
	};
};

const optional = (form: FormData, key: string) => Number(form.get(key)) || null;

export const actions: Actions = {
	save: async ({ request, params }) => {
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		const date = String(form.get('date') ?? '');
		if (!name) return fail(400, { error: 'A game needs a name.' });
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(400, { error: 'Pick a date.' });
		db().update(games)
			.set({
				name,
				date,
				teamAId: optional(form, 'teamAId'),
				teamBId: optional(form, 'teamBId'),
				gymId: optional(form, 'gymId'),
				notes: String(form.get('notes') ?? '').trim() || null
			})
			.where(eq(games.id, Number(params.id)))
			.run();
		return { saved: true };
	}
};
