import { isAbsolute, join, resolve } from 'node:path';

/** The settings file, `~/Library/Application Support/clipper/settings.json`. */
export type Settings = { library?: string };

/** Reads the settings file's text. Anything unreadable counts as no settings. */
export function parseSettings(text: string | null): Settings {
	if (!text) return {};
	try {
		const raw: unknown = JSON.parse(text);
		const library = (raw as Settings | null)?.library;
		return typeof library === 'string' && isAbsolute(library) ? { library } : {};
	} catch {
		return {};
	}
}

/** `CLIPPER_LIBRARY` wins, then the library the user chose, then `~/Clipper`. */
export function startingLibrary(env: string | undefined, saved: Settings, home: string): string {
	return resolve(env || saved.library || join(home, 'Clipper'));
}
