export const PROXY_STATUSES = ['pending', 'running', 'ready', 'failed'] as const;
export type ProxyStatus = (typeof PROXY_STATUSES)[number];

/**
 * Why a source can't be read. `gone`: its file was not found on the last scan, and it comes back
 * when the file does. `removed`: the user removed its folder or file from Footage, and it stays
 * missing until they add it back.
 */
export const MISSING = ['gone', 'removed'] as const;
export type Missing = (typeof MISSING)[number];

export const EXPORT_MODES = ['copy', 'encode'] as const;
export type ExportMode = (typeof EXPORT_MODES)[number];
export type ExportState = { mode: ExportMode; status: 'queued' | 'running' | 'done' | 'failed'; error?: string };

export const ACTIONS = [
	'score',
	'assist',
	'block',
	'steal',
	'rebound',
	'turnover',
	'foul',
	'other'
] as const;
export type Action = (typeof ACTIONS)[number];

export const ACTION_LABELS: Record<Action, string> = {
	score: 'Score',
	assist: 'Assist',
	block: 'Block',
	steal: 'Steal',
	rebound: 'Rebound',
	turnover: 'Turnover',
	foul: 'Foul',
	other: 'Other'
};

export const ACTION_KEYS: Record<string, Action> = {
	s: 'score',
	a: 'assist',
	b: 'block',
	t: 'steal',
	r: 'rebound',
	v: 'turnover',
	f: 'foul'
};

export const PLAYER_HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;
