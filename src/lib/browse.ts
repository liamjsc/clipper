import { isVideoFile } from './gopro.ts';

/** The folder browser picks a folder, or a video file. */
export type BrowseMode = 'folder' | 'file';

export type Entry = { name: string; path: string; kind: 'dir' | 'file' };

export type Listing = {
	path: string;
	parent: string | null;
	/** A file the user pasted, shown selected in its folder. */
	selected: string | null;
	entries: Entry[];
	shortcuts: { label: string; path: string }[];
};

const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

/** What the browser shows in a folder: subfolders, then video files in file mode. Hidden names are left out. */
export function visibleEntries(entries: readonly Entry[], mode: BrowseMode): Entry[] {
	const shown = entries.filter((e) => !e.name.startsWith('.'));
	const dirs = shown.filter((e) => e.kind === 'dir').sort(byName);
	const files = mode === 'file' ? shown.filter((e) => e.kind === 'file' && isVideoFile(e.name)).sort(byName) : [];
	return [...dirs, ...files];
}

/** Expands a leading `~` the way a shell would. */
export function expandHome(path: string, home: string): string {
	return path === '~' || path.startsWith('~/') ? home + path.slice(1) : path;
}
