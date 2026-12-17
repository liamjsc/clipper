import { error, json } from '@sveltejs/kit';
import { copyReel, findReel, reelWithLines } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/** A new draft with a queued or rendered reel's lines, fill, and options. A draft is edited in place instead. */
export const POST: RequestHandler = ({ params }) => {
	const reel = findReel(params.id);
	if (reel.status === 'draft') error(400, 'A draft can be edited as it is.');
	return json(reelWithLines(copyReel(reel)), { status: 201 });
};
