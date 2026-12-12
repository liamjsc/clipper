import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db, sources } from '$lib/server/db/index';
import { videoUrl } from '$lib/sessions';
import type { RequestHandler } from './$types';

/** The editor moved to `/videos/<fileName>`. Old links and bookmarks land on the same video. */
export const GET: RequestHandler = ({ params, url }) => {
	const source = db().select({ fileName: sources.fileName }).from(sources).where(eq(sources.id, Number(params.sid))).get();
	if (!source) error(404, 'No such video');
	redirect(308, `${videoUrl(source.fileName)}${url.search}`);
};
