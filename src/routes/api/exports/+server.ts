import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { EXPORT_MODES, type ExportMode } from '$lib/domain';
import { readJson } from '$lib/server/body';
import { clips, db } from '$lib/server/db/index';
import { queueExports } from '$lib/server/jobs';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	const mode = body.mode as ExportMode;
	if (!EXPORT_MODES.includes(mode)) error(400, 'Mode is copy or encode');
	const inSession = db()
		.select({ id: clips.id })
		.from(clips)
		.where(eq(clips.sessionId, Number(body.sessionId)))
		.all()
		.map((c) => c.id);
	const wanted = Array.isArray(body.clipIds) ? body.clipIds.map(Number) : inSession;
	const clipIds = wanted.filter((id) => inSession.includes(id));
	if (clipIds.length === 0) error(400, 'No clips to export');
	queueExports(clipIds, mode);
	return json({ queued: clipIds });
};
