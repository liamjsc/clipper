import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { readJson } from '$lib/server/body';
import { db, exports, reels } from '$lib/server/db/index';
import { library } from '$lib/server/library';
import type { RequestHandler } from './$types';

/** The library's folders Settings can open, by name. */
const FOLDERS = ['root', 'raw', 'proxy', 'thumbs', 'clips', 'reels', 'music'] as const;

/**
 * Shows an exported clip (`exportId`) or a rendered reel (`reelId`) in Finder, or opens one of the
 * library's folders (`folder`, a name from FOLDERS). Only paths clipper wrote are accepted.
 */
export const POST: RequestHandler = async ({ request }) => {
	const { exportId, reelId, folder } = await readJson(request);
	if (folder !== undefined) {
		if (!FOLDERS.includes(folder as (typeof FOLDERS)[number])) error(404, 'No such folder');
		execFile('open', [library()[folder as (typeof FOLDERS)[number]]]);
		return new Response(null, { status: 204 });
	}
	const path =
		reelId !== undefined
			? db().select({ path: reels.path }).from(reels).where(eq(reels.id, Number(reelId))).get()?.path
			: db().select({ path: exports.path }).from(exports).where(eq(exports.id, Number(exportId))).get()?.path;
	if (!path) error(404, reelId !== undefined ? 'No such reel' : 'No such export');
	execFile('open', ['-R', path]);
	return new Response(null, { status: 204 });
};
