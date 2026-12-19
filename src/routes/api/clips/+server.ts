import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { optionalId, parseSpan, parseTag, readCrop, readJson } from '$lib/server/body';
import { clips, clipTags, db, sources } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

/** Creates a clip. Undo restores a deleted clip by sending its old id, note, crop, and tags. */
export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	const source = db().select().from(sources).where(eq(sources.id, Number(body.sourceId))).get();
	if (!source) error(404, 'No such source');
	const span = parseSpan(body, source.durationS);
	const id = optionalId(body.id);
	if (id && db().select({ id: clips.id }).from(clips).where(eq(clips.id, id)).get()) error(409, 'That clip already exists');
	const note = String(body.note ?? '').trim() || null;
	const crop = readCrop(body.crop);
	const tags = Array.isArray(body.tags) ? body.tags.map((t) => parseTag(t as Record<string, unknown>)) : [];
	const clip = db().transaction((tx) => {
		const row = tx
			.insert(clips)
			.values({ id: id ?? undefined, sessionId: source.sessionId, sourceId: source.id, ...span, note, crop })
			.returning()
			.get();
		for (const { id: tagId, ...tag } of tags) tx.insert(clipTags).values({ id: tagId ?? undefined, clipId: row.id, ...tag }).run();
		return row;
	});
	return json(clip, { status: 201 });
};
