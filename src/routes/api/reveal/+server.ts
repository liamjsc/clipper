import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { readJson } from '$lib/server/body';
import { db, exports } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

/** Shows an exported file in Finder. Only paths clipper wrote are accepted. */
export const POST: RequestHandler = async ({ request }) => {
	const { exportId } = await readJson(request);
	const row = db().select().from(exports).where(eq(exports.id, Number(exportId))).get();
	if (!row) error(404, 'No such export');
	execFile('open', ['-R', row.path]);
	return new Response(null, { status: 204 });
};
