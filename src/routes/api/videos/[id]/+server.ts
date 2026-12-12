import { error, json } from '@sveltejs/kit';
import { deleteVideo } from '$lib/server/videos';
import type { RequestHandler } from './$types';

/** Deletes a video, its clips, and its file (to the Trash). Answers with the session's id, or null if the session went too. */
export const DELETE: RequestHandler = async ({ params }) => {
	let deleted: Awaited<ReturnType<typeof deleteVideo>>;
	try {
		deleted = await deleteVideo(Number(params.id));
	} catch (e) {
		error(500, (e as Error).message);
	}
	if (!deleted) error(404, 'No such video');
	return json(deleted);
};
