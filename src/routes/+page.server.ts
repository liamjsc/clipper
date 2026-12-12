import { fail } from '@sveltejs/kit';
import { and, asc, desc, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, isAbsolute, resolve } from 'node:path';
import type { SpriteIndex } from '$lib/ffmpeg';
import { gameDate } from '$lib/games';
import { isVideoFile } from '$lib/gopro';
import { chapterGroups } from '$lib/sources';
import { clips, db, folders, games, sources, type Source } from '$lib/server/db/index';
import { importFile, importFootage, importSettled, type ImportResult } from '$lib/server/importer';
import { pump } from '$lib/server/jobs';
import { checkTools, library, PINNED } from '$lib/server/library';
import { switchLibrary } from '$lib/server/switch';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const tools = checkTools();
	const imported: ImportResult = tools.ffprobe ? await importFootage() : { added: [], failed: [] };
	const allGames = db().select().from(games).orderBy(desc(games.date), desc(games.id)).all();
	const allSources = db().select().from(sources).orderBy(asc(sources.recordedAt)).all();
	const withSprites = await Promise.all(allSources.map(async (s) => ({ ...s, sprite: await spriteOf(s) })));
	return {
		library: { root: library().root, pinned: PINNED },
		tools,
		imported,
		footage: {
			folders: db()
				.select()
				.from(folders)
				.orderBy(asc(folders.id))
				.all()
				.map((f) => ({ ...f, found: existsSync(f.path), files: allSources.filter((s) => s.folderId === f.id).length })),
			files: allSources
				.filter((s) => s.folderId === null && s.missing !== 'removed')
				.map(({ id, path, missing }) => ({ id, path, missing }))
		},
		games: allGames.map((g) => ({ ...g, groups: chapterGroups(withSprites.filter((s) => s.gameId === g.id)) }))
	};
};

/** The sprite index of a source whose proxy is ready. Its first tile is the row's thumbnail. */
async function spriteOf(source: Source): Promise<SpriteIndex | null> {
	if (source.proxyStatus !== 'ready' || !source.thumbsPath) return null;
	const json = await readFile(source.thumbsPath.replace(/\.jpg$/, '.json'), 'utf8').catch(() => null);
	return json ? (JSON.parse(json) as SpriteIndex) : null;
}

/** A path from the folder browser, checked to be the kind of thing the action wants. */
function chosenPath(form: FormData, want: 'folder' | 'video'): string | null {
	const raw = String(form.get('path') ?? '');
	if (!isAbsolute(raw)) return null;
	const path = resolve(raw);
	const info = statSync(path, { throwIfNoEntry: false });
	if (want === 'folder') return info?.isDirectory() ? path : null;
	return info?.isFile() && isVideoFile(basename(path)) ? path : null;
}

function id(form: FormData, key: string): number | null {
	const n = Number(form.get(key));
	return Number.isInteger(n) && n > 0 ? n : null;
}

export const actions: Actions = {
	useLibrary: async ({ request }) => {
		const path = String((await request.formData()).get('path') ?? '');
		if (!isAbsolute(path)) return fail(400, { error: 'Choose a folder for the library.' });
		try {
			await switchLibrary(resolve(path));
		} catch (e) {
			return fail(500, { error: `Couldn't open a library in ${path}: ${e instanceof Error ? e.message : e}` });
		}
	},

	rescan: async () => {
		await importFootage();
	},

	addFolder: async ({ request }) => {
		const path = chosenPath(await request.formData(), 'folder');
		if (!path) return fail(400, { error: 'Choose a folder.' });
		const row = db().insert(folders).values({ path }).onConflictDoNothing().returning().get();
		// A scan already running listed the folders before this one.
		await importSettled();
		await importFootage();
		return { notice: row ? `Added ${path}.` : `${path} is already a footage folder.` };
	},

	addFile: async ({ request }) => {
		const path = chosenPath(await request.formData(), 'video');
		if (!path) return fail(400, { error: 'Choose an .mp4 or .mov file.' });
		try {
			const added = await importFile(path);
			return { notice: added ? `Added ${basename(path)}.` : `${basename(path)} is already in the library.` };
		} catch (e) {
			return fail(400, { error: `Couldn't read ${basename(path)}: ${e instanceof Error ? e.message : e}` });
		}
	},

	removeFolder: async ({ request }) => {
		const folderId = id(await request.formData(), 'folderId');
		if (!folderId) return fail(400, { error: 'No such folder.' });
		db().transaction((tx) => {
			tx.update(sources).set({ folderId: null, missing: 'removed' }).where(eq(sources.folderId, folderId)).run();
			tx.delete(folders).where(eq(folders.id, folderId)).run();
		});
	},

	removeFile: async ({ request }) => {
		const sourceId = id(await request.formData(), 'sourceId');
		if (!sourceId) return fail(400, { error: 'No such file.' });
		db().update(sources).set({ missing: 'removed' }).where(and(eq(sources.id, sourceId), isNull(sources.folderId))).run();
	},

	retryProxy: async ({ request }) => {
		const sourceId = id(await request.formData(), 'sourceId');
		if (!sourceId) return fail(400, { error: 'No such source.' });
		db().update(sources).set({ proxyStatus: 'pending', error: null }).where(eq(sources.id, sourceId)).run();
		pump();
	},

	renameGame: async ({ request }) => {
		const form = await request.formData();
		const gameId = id(form, 'gameId');
		const name = String(form.get('name') ?? '').trim();
		if (!gameId || !name) return fail(400, { error: 'A game needs a name.' });
		db().update(games).set({ name }).where(eq(games.id, gameId)).run();
	},

	moveSource: async ({ request }) => {
		const form = await request.formData();
		const sourceId = id(form, 'sourceId');
		const target = String(form.get('gameId') ?? '');
		const source = sourceId ? db().select().from(sources).where(eq(sources.id, sourceId)).get() : undefined;
		if (!source) return fail(404, { error: 'No such source.' });
		db().transaction((tx) => {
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
