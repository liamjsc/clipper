import type { Missing } from './domain.ts';

/** A source as a scan sees it. */
export type KnownSource = {
	id: number;
	path: string;
	fileName: string;
	folderId: number | null;
	missing: Missing | null;
	sizeBytes: number;
	durationS: number;
};

/** A video file found in a footage folder or one of its subfolders. */
export type FoundFile = { path: string; folderId: number; sizeBytes: number };

/** What a scan writes to a source it has. A source that came back at a new path gets that path. */
export type SourceChange = { id: number; path: string; folderId: number | null; missing: Missing | null };

export type Skipped = { fileName: string; error: string };

/** What a scan does: the changes to the sources clipper has, the new files to import, and the files it leaves alone, with why. */
export type Reconciled = { changes: SourceChange[]; fresh: FoundFile[]; skipped: Skipped[] };

/** How far a returned file's length may be from its source's, in seconds, for a file of another size to count as the same recording. */
export const SAME_LENGTH_S = 0.1;

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const keyOf = (name: string) => name.toLowerCase();

/** The sources whose file is not at its path, by file name whatever the case. Only these can come back somewhere else. */
function away(known: readonly KnownSource[], found: readonly FoundFile[], exists: (path: string) => boolean): Map<string, KnownSource> {
	const here = new Set(found.map((f) => f.path));
	return new Map(known.filter((s) => !here.has(s.path) && !exists(s.path)).map((s) => [keyOf(s.fileName), s]));
}

/**
 * The found files that may be a source come back at a new path but are not its size, so their
 * length decides. The scan probes these and passes their lengths to `reconcile`.
 */
export function toMeasure(known: readonly KnownSource[], found: readonly FoundFile[], exists: (path: string) => boolean): FoundFile[] {
	const gone = away(known, found, exists);
	return found.filter((f) => {
		const s = gone.get(keyOf(nameOf(f.path)));
		return s !== undefined && s.sizeBytes !== f.sizeBytes;
	});
}

/**
 * What a scan changes. A file found in a folder belongs to that folder and is present. Any other
 * source is present if its file exists, except one the user removed, which stays missing until its
 * folder or file is added back.
 *
 * A found file at a path no source has, with the name of a source whose file is not at its path,
 * is that source come back: the source takes the file's path and folder, and is present. It must
 * be the source's size, or have a length (from `lengths`, by path) within `SAME_LENGTH_S` of it.
 * Otherwise it is a different file and is skipped. The first file that matches wins. Any other
 * file with a name a source or an earlier file has is skipped, and the rest are new.
 */
export function reconcile(
	known: readonly KnownSource[],
	found: readonly FoundFile[],
	exists: (path: string) => boolean,
	lengths: ReadonlyMap<string, number> = new Map()
): Reconciled {
	const folderOf = new Map(found.map((f) => [f.path, f.folderId]));
	const paths = new Set(known.map((s) => s.path));
	const gone = away(known, found, exists);
	const holders = new Map(known.map((s) => [keyOf(s.fileName), s.path]));
	const back = new Map<number, FoundFile>();
	const fresh: FoundFile[] = [];
	const skipped: Skipped[] = [];
	for (const f of found) {
		if (paths.has(f.path)) continue;
		const fileName = nameOf(f.path);
		const key = keyOf(fileName);
		const source = gone.get(key);
		if (source && !back.has(source.id)) {
			const length = lengths.get(f.path);
			if (f.sizeBytes === source.sizeBytes || (length !== undefined && Math.abs(length - source.durationS) <= SAME_LENGTH_S)) {
				back.set(source.id, f);
				holders.set(key, f.path);
			} else {
				skipped.push({ fileName, error: `a different file with this name is in the library, last seen at ${source.path}` });
			}
			continue;
		}
		const holder = holders.get(key);
		if (holder !== undefined) {
			skipped.push({ fileName, error: `another video with this name is already in the library, at ${holder}` });
			continue;
		}
		holders.set(key, f.path);
		fresh.push(f);
	}

	const changes: SourceChange[] = [];
	for (const s of known) {
		const returned = back.get(s.id);
		const folderId = folderOf.get(s.path);
		const next: SourceChange = returned
			? { id: s.id, path: returned.path, folderId: returned.folderId, missing: null }
			: folderId !== undefined
				? { id: s.id, path: s.path, folderId, missing: null }
				: { id: s.id, path: s.path, folderId: s.folderId, missing: s.missing === 'removed' ? 'removed' : exists(s.path) ? null : 'gone' };
		if (next.path !== s.path || next.folderId !== s.folderId || next.missing !== s.missing) changes.push(next);
	}
	return { changes, fresh, skipped };
}
