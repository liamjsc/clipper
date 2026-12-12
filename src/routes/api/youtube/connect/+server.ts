import { redirect } from '@sveltejs/kit';
import { GoogleError } from '$lib/server/google';
import { startConnect } from '$lib/server/youtube';
import type { RequestHandler } from './$types';

/**
 * Sends the browser to Google's sign-in. Google sends it back to this server's callback on
 * 127.0.0.1, the loopback address a desktop-app client accepts on any port.
 */
export const GET: RequestHandler = ({ url }) => {
	const back = new URL('/api/youtube/callback', url);
	back.hostname = '127.0.0.1';
	let to: string;
	try {
		to = startConnect(back.toString());
	} catch (e) {
		if (!(e instanceof GoogleError)) throw e;
		to = `/settings?youtube_error=${encodeURIComponent(e.message)}`;
	}
	redirect(303, to);
};
