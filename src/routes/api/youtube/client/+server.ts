import { error, json } from '@sveltejs/kit';
import { readJson } from '$lib/server/body';
import { connection, forgetClient, saveClient } from '$lib/server/youtube';
import type { RequestHandler } from './$types';

/** Saves the Google OAuth client ID and secret to the settings file. Neither comes back to the browser. */
export const PUT: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
	const clientSecret = typeof body.clientSecret === 'string' ? body.clientSecret.trim() : '';
	if (!clientId || !clientSecret) error(400, 'Paste both the client ID and the client secret.');
	if (connection().kind === 'unavailable') error(409, 'There is no settings file to keep them in.');
	saveClient({ clientId, clientSecret });
	return json(connection());
};

/** Disconnects and forgets the client ID and secret. */
export const DELETE: RequestHandler = async () => {
	const revoked = await forgetClient();
	return json({ ...connection(), revoked });
};
