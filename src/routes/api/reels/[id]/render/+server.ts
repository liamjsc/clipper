import { error, json } from '@sveltejs/kit';
import { pump } from '$lib/server/jobs';
import { offlineNote } from '$lib/reels';
import { findReel, offlineFilesOf, queueDraft } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/** Queues a draft's render. Its lines are what it renders, and it can't change after this. */
export const POST: RequestHandler = ({ params }) => {
	const reel = findReel(params.id, true);
	if (reel.lines.length === 0) error(400, 'The timeline has no clips.');
	const offline = offlineFilesOf(reel);
	if (offline.length) error(400, offlineNote(offline));
	queueDraft(reel);
	pump();
	return json({ id: reel.id }, { status: 202 });
};
