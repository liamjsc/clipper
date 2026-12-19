import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { readCrop, readJson, parseSpan } from '$lib/server/body';
import { clips, db, sources } from '$lib/server/db/index';
import { noteLostLines } from '$lib/server/reels';
import type { RequestHandler } from './$types';

function find(id: string) {
	const row = db()
		.select({ clip: clips, durationS: sources.durationS })
		.from(clips)
		.innerJoin(sources, eq(sources.id, clips.sourceId))
		.where(eq(clips.id, Number(id)))
		.get();
	if (!row) error(404, 'No such clip');
	return row;
}

export const PATCH: RequestHandler = async ({ params, request }) => {
	const { clip, durationS } = find(params.id);
	const body = await readJson(request);
	const span = 'inS' in body || 'outS' in body ? parseSpan({ inS: clip.inS, outS: clip.outS, ...body }, durationS) : {};
	const note = 'note' in body ? String(body.note ?? '').trim() || null : clip.note;
	const crop = 'crop' in body ? readCrop(body.crop) : clip.crop;
	return json(db().update(clips).set({ ...span, note, crop }).where(eq(clips.id, clip.id)).returning().get());
};

export const DELETE: RequestHandler = ({ params }) => {
	const { clip } = find(params.id);
	db().transaction((tx) => {
		noteLostLines(tx, [clip.id]);
		tx.delete(clips).where(eq(clips.id, clip.id)).run();
	});
	return new Response(null, { status: 204 });
};
