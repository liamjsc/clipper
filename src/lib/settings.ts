import { isAbsolute, join, resolve } from 'node:path';
import { parseRect, type Rect } from './crop.ts';

/** A Google OAuth client of type Desktop app, which the user makes once per Google account. */
export type YouTubeClient = { clientId: string; clientSecret: string };

/** The client, and once connected, the refresh token and the channel it uploads to. Never logged or sent to the browser. */
export type YouTubeSettings = YouTubeClient & { refreshToken?: string; channelTitle?: string };

/** Framing the user saved: the Scoreboard rect, one for each library, keyed by the library's folder. */
export type CropSettings = { scoreboard: Record<string, Rect> };

/** The settings file, `~/Library/Application Support/clipper/settings.json`. */
export type Settings = { library?: string; youtube?: YouTubeSettings; crop?: CropSettings };

const text = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : undefined);

/** Reads the settings file's text. Anything unreadable counts as no settings. */
export function parseSettings(source: string | null): Settings {
	if (!source) return {};
	let raw: Record<string, unknown>;
	try {
		raw = JSON.parse(source) ?? {};
	} catch {
		return {};
	}
	if (typeof raw !== 'object') return {};
	const settings: Settings = {};
	const library = text(raw.library);
	if (library && isAbsolute(library)) settings.library = library;
	const y = (raw.youtube ?? {}) as Record<string, unknown>;
	const clientId = text(y.clientId);
	const clientSecret = text(y.clientSecret);
	if (clientId && clientSecret) {
		const refreshToken = text(y.refreshToken);
		const channelTitle = text(y.channelTitle);
		settings.youtube = { clientId, clientSecret, ...(refreshToken && { refreshToken }), ...(channelTitle && { channelTitle }) };
	}
	const boards = ((raw.crop ?? {}) as Record<string, unknown>).scoreboard;
	const scoreboard: Record<string, Rect> = {};
	for (const [folder, value] of Object.entries(boards && typeof boards === 'object' ? boards : {})) {
		const rect = parseRect(value);
		if (isAbsolute(folder) && !('error' in rect)) scoreboard[folder] = rect;
	}
	if (Object.keys(scoreboard).length) settings.crop = { scoreboard };
	return settings;
}

/**
 * Where the settings file is: `CLIPPER_SETTINGS`, or the one in Application Support. With
 * `CLIPPER_LIBRARY` set and no `CLIPPER_SETTINGS`, there is none, so a test or a runner never reads
 * or changes the user's settings.
 */
export function settingsPath(env: { CLIPPER_SETTINGS?: string; CLIPPER_LIBRARY?: string }, home: string): string | null {
	if (env.CLIPPER_SETTINGS) return resolve(env.CLIPPER_SETTINGS);
	if (env.CLIPPER_LIBRARY) return null;
	return join(home, 'Library', 'Application Support', 'clipper', 'settings.json');
}

/** `CLIPPER_LIBRARY` wins, then the library the user chose, then `~/Clipper`. */
export function startingLibrary(env: string | undefined, saved: Settings, home: string): string {
	return resolve(env || saved.library || join(home, 'Clipper'));
}
