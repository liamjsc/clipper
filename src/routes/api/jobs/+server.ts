import { json } from '@sveltejs/kit';
import { db, sources } from '$lib/server/db/index';
import { exportStates, running, songJobs } from '$lib/server/jobs';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	const rows = db()
		.select({ id: sources.id, proxyStatus: sources.proxyStatus, error: sources.error })
		.from(sources)
		.all();
	return json({ running: running(), sources: rows, exports: exportStates(), songs: songJobs() });
};
