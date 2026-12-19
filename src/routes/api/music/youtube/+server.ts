import { error, json } from '@sveltejs/kit';
import { queueSong } from '$lib/server/jobs';
import { parseVideoUrl } from '$lib/ytdlp';
import type { RequestHandler } from './$types';

/** Queues a download of a YouTube video's audio into the music folder from `{ url }`. Poll `/api/jobs` for its `songs` entry. */
export const POST: RequestHandler = async ({ request }) => {
	const body: unknown = await request.json().catch(() => null);
	const text = (body as { url?: unknown } | null)?.url;
	const link = parseVideoUrl(typeof text === 'string' ? text : '');
	if (!link.ok) error(400, link.error);
	return json({ jobId: queueSong(link.url) }, { status: 202 });
};
