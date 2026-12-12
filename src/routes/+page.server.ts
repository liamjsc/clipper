import { fail } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { statSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { isVideoFile } from '$lib/gopro';
import { clips, db, folders, sessions, sources } from '$lib/server/db/index';
import { importFile, importFootage, importSettled, type ImportResult } from '$lib/server/importer';
import { pump } from '$lib/server/jobs';
import { checkTools } from '$lib/server/library';
import { footageView } from '$lib/server/footage';
import { sessionOverview } from '$lib/server/queries';
import { dropEmptySessions } from '$lib/server/sessions';
import { switchLibrary } from '$lib/server/switch';
import { typedName } from '$lib/sessions';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const tools = checkTools();
	const imported: ImportResult = tools.ffprobe ? await importFootage() : { added: [], failed: [] };
	return { ...footageView(tools), imported, sessions: await sessionOverview() };
};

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
			return fail(400, { error: `Couldn't add ${basename(path)}: ${e instanceof Error ? e.message : e}` });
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

	renameSession: async ({ request }) => {
		const form = await request.formData();
		const sessionId = id(form, 'sessionId');
		const session = sessionId ? db().select().from(sessions).where(eq(sessions.id, sessionId)).get() : undefined;
		if (!session) return fail(404, { error: 'No such session.' });
		db().update(sessions).set({ name: typedName(String(form.get('name') ?? ''), session.date) }).where(eq(sessions.id, session.id)).run();
	},

	/** Moves a video and its clips to another session, or to a new session on the same date as its own. */
	moveSource: async ({ request }) => {
		const form = await request.formData();
		const sourceId = id(form, 'sourceId');
		const target = String(form.get('sessionId') ?? '');
		const source = sourceId ? db().select().from(sources).where(eq(sources.id, sourceId)).get() : undefined;
		if (!source) return fail(404, { error: 'No such video.' });
		db().transaction((tx) => {
			const { date } = tx.select({ date: sessions.date }).from(sessions).where(eq(sessions.id, source.sessionId)).get()!;
			const sessionId = target === 'new' ? tx.insert(sessions).values({ date }).returning({ id: sessions.id }).get().id : Number(target);
			tx.update(sources).set({ sessionId }).where(eq(sources.id, source.id)).run();
			tx.update(clips).set({ sessionId }).where(eq(clips.sourceId, source.id)).run();
			dropEmptySessions(tx);
		});
	}
};
