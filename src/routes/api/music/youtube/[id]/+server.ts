import { stopSong } from '$lib/server/jobs';
import type { RequestHandler } from './$types';

/** Stops a song's download and forgets it. */
export const DELETE: RequestHandler = async ({ params }) => {
	await stopSong(Number(params.id));
	return new Response(null, { status: 204 });
};
