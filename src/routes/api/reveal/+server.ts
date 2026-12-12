import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { readJson } from '$lib/server/body';
import { db, exports, reels } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

/** Shows an exported clip (`exportId`) or a rendered reel (`reelId`) in Finder. Only paths clipper wrote are accepted. */
export const POST: RequestHandler = async ({ request }) => {
	const { exportId, reelId } = await readJson(request);
	const path =
		reelId !== undefined
			? db().select({ path: reels.path }).from(reels).where(eq(reels.id, Number(reelId))).get()?.path
			: db().select({ path: exports.path }).from(exports).where(eq(exports.id, Number(exportId))).get()?.path;
	if (!path) error(404, reelId !== undefined ? 'No such reel' : 'No such export');
	execFile('open', ['-R', path]);
	return new Response(null, { status: 204 });
};
