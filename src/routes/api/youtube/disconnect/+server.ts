import { json } from '@sveltejs/kit';
import { connection, disconnect } from '$lib/server/youtube';
import type { RequestHandler } from './$types';

/** Revokes clipper's access at Google and forgets the token. `revoked` is false when Google didn't confirm. */
export const POST: RequestHandler = async () => {
	const revoked = await disconnect();
	return json({ ...connection(), revoked });
};
