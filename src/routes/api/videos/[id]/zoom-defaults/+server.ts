import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { readJson } from '$lib/server/body';
import { db, sources } from '$lib/server/db/index';
import { parseZoomDefault, setZoomDefault } from '$lib/zoomDefaults';
import type { RequestHandler } from './$types';

/** Saves `{ zoom, rect }` as the video's rect for that preset, or clears it when `rect` is null. Answers with the video's defaults. */
export const PUT: RequestHandler = async ({ params, request }) => {
	const body = parseZoomDefault(await readJson(request));
	if ('error' in body) error(400, body.error);
	const source = db().select({ id: sources.id, zoomDefaults: sources.zoomDefaults }).from(sources).where(eq(sources.id, Number(params.id))).get();
	if (!source) error(404, 'No such video');
	const zoomDefaults = setZoomDefault(source.zoomDefaults, body.zoom, body.rect);
	db().update(sources).set({ zoomDefaults }).where(eq(sources.id, source.id)).run();
	return json({ zoomDefaults });
};
