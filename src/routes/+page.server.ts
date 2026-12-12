import { fail } from '@sveltejs/kit';
import { asc, desc, eq, inArray, notInArray } from 'drizzle-orm';
import { existsSync } from 'node:fs';
import { gameDate } from '$lib/games';
import { chapterGroups } from '$lib/sources';
import { clips, db, games, sources } from '$lib/server/db/index';
import { importRaw, type ImportResult } from '$lib/server/importer';
import { pump } from '$lib/server/jobs';
import { checkTools, LIBRARY } from '$lib/server/library';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const tools = checkTools();
	const imported: ImportResult = tools.ffprobe ? await importRaw() : { added: [], failed: [] };
	if (imported.added.length) pump();
	const allGames = db.select().from(games).orderBy(desc(games.date), desc(games.id)).all();
	const allSources = db.select().from(sources).orderBy(asc(sources.recordedAt)).all();
	return {
		library: LIBRARY,
		tools,
		imported,
		games: allGames.map((g) => ({
			...g,
			groups: chapterGroups(
				allSources
					.filter((s) => s.gameId === g.id)
					.map((s) => ({ ...s, missing: !existsSync(s.path) }))
			)
		}))
	};
};

function id(form: FormData, key: string): number | null {
	const n = Number(form.get(key));
	return Number.isInteger(n) && n > 0 ? n : null;
}

export const actions: Actions = {
	rescan: async () => {
		await importRaw();
		pump();
	},

	retryProxy: async ({ request }) => {
		const sourceId = id(await request.formData(), 'sourceId');
		if (!sourceId) return fail(400, { error: 'No such source.' });
		db.update(sources).set({ proxyStatus: 'pending', error: null }).where(eq(sources.id, sourceId)).run();
		pump();
	},

	renameGame: async ({ request }) => {
		const form = await request.formData();
		const gameId = id(form, 'gameId');
		const name = String(form.get('name') ?? '').trim();
		if (!gameId || !name) return fail(400, { error: 'A game needs a name.' });
		db.update(games).set({ name }).where(eq(games.id, gameId)).run();
	},

	moveSource: async ({ request }) => {
		const form = await request.formData();
		const sourceId = id(form, 'sourceId');
		const target = String(form.get('gameId') ?? '');
		const source = sourceId ? db.select().from(sources).where(eq(sources.id, sourceId)).get() : undefined;
		if (!source) return fail(404, { error: 'No such source.' });
		db.transaction((tx) => {
			let gameId = Number(target);
			if (target === 'new') {
				const date = gameDate(source.recordedAt);
				gameId = tx.insert(games).values({ date, name: date }).returning({ id: games.id }).get().id;
			}
			tx.update(sources).set({ gameId }).where(eq(sources.id, source.id)).run();
			tx.update(clips).set({ gameId }).where(eq(clips.sourceId, source.id)).run();
			const used = tx.selectDistinct({ id: sources.gameId }).from(sources).all().map((r) => r.id);
			const empty = tx.select({ id: games.id }).from(games).where(notInArray(games.id, used)).all().map((r) => r.id);
			if (empty.length) tx.delete(games).where(inArray(games.id, empty)).run();
		});
	}
};
