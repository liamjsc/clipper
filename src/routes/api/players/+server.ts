import { json } from '@sveltejs/kit';
import { readJson } from '$lib/server/body';
import { parsePlayer, savePlayer } from '$lib/server/players';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	return json(savePlayer(parsePlayer(await readJson(request))), { status: 201 });
};
