import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { parseSettings, settingsPath, type Settings } from '../settings.ts';

/** The settings file, or null when `CLIPPER_LIBRARY` is set without `CLIPPER_SETTINGS`. */
export const SETTINGS_FILE = settingsPath(process.env, homedir());

function readText(): string | null {
	if (!SETTINGS_FILE) return null;
	try {
		return readFileSync(SETTINGS_FILE, 'utf8');
	} catch {
		return null;
	}
}

export function readSettings(): Settings {
	return parseSettings(readText());
}

/**
 * Writes `patch` over the settings file's keys and keeps the others. A key set to undefined is
 * removed. The file is readable by the user only, since it holds YouTube secrets, and is replaced
 * whole by a rename. Throws when there is no settings file.
 */
export function saveSettings(patch: Partial<Settings>): void {
	if (!SETTINGS_FILE) throw new Error('There is no settings file: CLIPPER_LIBRARY is set without CLIPPER_SETTINGS.');
	let current: Record<string, unknown> = {};
	try {
		const raw = JSON.parse(readText() ?? '{}');
		if (raw && typeof raw === 'object') current = raw;
	} catch {
		// An unreadable file is replaced.
	}
	const next = JSON.stringify({ ...current, ...patch }, null, '\t') + '\n';
	mkdirSync(dirname(SETTINGS_FILE), { recursive: true });
	writeFileSync(`${SETTINGS_FILE}.part`, next, { mode: 0o600 });
	renameSync(`${SETTINGS_FILE}.part`, SETTINGS_FILE);
}
