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

/** Letters the editor already uses, so no action can take them as its key. */
export const RESERVED_KEYS: Readonly<Record<string, string>> = {
	e: 'edit clip',
	i: 'mark in',
	j: 'shuttle back',
	k: 'play and pause',
	l: 'shuttle forward',
	o: 'mark out'
};

export const PLAYER_HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;

/** How a reel orders its clips: by session and clip order, grouped by player, or a fixed shuffle. */
export const REEL_ORDERS = ['time', 'player', 'shuffle'] as const;
export type ReelOrder = (typeof REEL_ORDERS)[number];

export const REEL_AUDIO = ['original', 'none'] as const;
export type ReelAudio = (typeof REEL_AUDIO)[number];

export const REEL_STATUSES = ['draft', 'queued', 'rendering', 'ready', 'failed'] as const;
export type ReelStatus = (typeof REEL_STATUSES)[number];

/** What a YouTube upload asks for. YouTube may set something else, such as private for an unverified project. */
export const YOUTUBE_PRIVACY = ['private', 'unlisted', 'public'] as const;
export type YouTubePrivacy = (typeof YOUTUBE_PRIVACY)[number];
