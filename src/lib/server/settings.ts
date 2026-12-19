import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { parseSettings, settingsPath, withoutRetired, type Settings } from '../settings.ts';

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

/** The file's keys as they are, or none when it is missing or unreadable. */
function readKeys(): Record<string, unknown> {
	try {
		const raw = JSON.parse(readText() ?? '{}');
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}

/**
 * Writes `patch` over the settings file's keys and keeps the others, less the retired ones
 * (`RETIRED_KEYS`). A key set to undefined is removed, and an unreadable file is replaced. The file
 * is readable by the user only, since it holds YouTube secrets, and is replaced whole by a rename.
 * Throws when there is no settings file.
 */
export function saveSettings(patch: Partial<Settings>): void {
	if (!SETTINGS_FILE) throw new Error('There is no settings file: CLIPPER_LIBRARY is set without CLIPPER_SETTINGS.');
	const next = JSON.stringify(withoutRetired({ ...readKeys(), ...patch }), null, '\t') + '\n';
	mkdirSync(dirname(SETTINGS_FILE), { recursive: true });
	writeFileSync(`${SETTINGS_FILE}.part`, next, { mode: 0o600 });
	renameSync(`${SETTINGS_FILE}.part`, SETTINGS_FILE);
}

/** Rewrites the settings file without its retired keys, when it holds any. The server runs it at startup. */
export function dropRetiredSettings(): void {
	if (!SETTINGS_FILE) return;
	const keys = readKeys();
	if (Object.keys(withoutRetired(keys)).length < Object.keys(keys).length) saveSettings({});
}
