import { redirect } from '@sveltejs/kit';
import { GoogleError } from '$lib/server/google';
import { finishConnect } from '$lib/server/youtube';
import type { RequestHandler } from './$types';

/** Google's redirect after sign-in. Finishes connecting, then shows Settings with the result. */
export const GET: RequestHandler = async ({ url }) => {
	let to = '/settings#youtube';
	try {
		await finishConnect(url.searchParams);
	} catch (e) {
		const message = e instanceof GoogleError ? e.message : 'Connecting to YouTube failed. Try again.';
		if (!(e instanceof GoogleError)) console.error('clipper youtube: connecting failed', e instanceof Error ? e.message : e);
		to = `/settings?youtube_error=${encodeURIComponent(message)}#youtube`;
	}
	redirect(303, to);
};
