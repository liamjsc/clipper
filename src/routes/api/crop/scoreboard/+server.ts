import { error, json } from '@sveltejs/kit';
import { parseRect } from '$lib/crop';
import { readJson } from '$lib/server/body';
import { library } from '$lib/server/library';
import { readSettings, saveSettings, SETTINGS_FILE } from '$lib/server/settings';
import type { RequestHandler } from './$types';

/**
 * Saves the rect in the body as the open library's Scoreboard preset, under `crop.scoreboard` in
 * the settings file, and returns it as saved. Other libraries keep theirs.
 */
export const PUT: RequestHandler = async ({ request }) => {
	if (!SETTINGS_FILE) error(400, 'There is no settings file to keep the scoreboard in, because CLIPPER_LIBRARY is set without CLIPPER_SETTINGS.');
	const rect = parseRect(await readJson(request));
	if ('error' in rect) error(400, rect.error);
	saveSettings({ crop: { scoreboard: { ...readSettings().crop?.scoreboard, [library().root]: rect } } });
	return json(rect);
};
