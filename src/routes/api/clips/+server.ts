import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { readJson, parseSpan } from '$lib/server/body';
import { clips, db, sources } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	const source = db().select().from(sources).where(eq(sources.id, Number(body.sourceId))).get();
	if (!source) error(404, 'No such source');
	const span = parseSpan(body, source.durationS);
	const clip = db().insert(clips).values({ gameId: source.gameId, sourceId: source.id, ...span }).returning().get();
	return json(clip, { status: 201 });
};
