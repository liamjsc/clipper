import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { EXPORT_MODES, type ExportMode } from '$lib/domain';
import { readJson } from '$lib/server/body';
import { clips, db, sources } from '$lib/server/db/index';
import { queueExports } from '$lib/server/jobs';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	const mode = body.mode as ExportMode;
	if (!EXPORT_MODES.includes(mode)) error(400, 'Mode is copy or encode');
	const inSession = db()
		.select({ id: clips.id, missing: sources.missing })
		.from(clips)
		.innerJoin(sources, eq(sources.id, clips.sourceId))
		.where(eq(clips.sessionId, Number(body.sessionId)))
		.all();
	// An export is cut from the original, so a clip whose video is not on this disk is left out.
	const onDisk = inSession.filter((c) => c.missing !== 'gone').map((c) => c.id);
	const wanted: number[] = Array.isArray(body.clipIds) ? body.clipIds.map(Number) : onDisk;
	const clipIds = wanted.filter((id) => onDisk.includes(id));
	if (clipIds.length === 0) error(400, onDisk.length < inSession.length ? 'The originals of these clips are not on this disk' : 'No clips to export');
	queueExports(clipIds, mode);
	return json({ queued: clipIds });
};
