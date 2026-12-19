import type { Missing } from './domain.ts';

export type KnownSource = { id: number; path: string; folderId: number | null; missing: Missing | null };

/** A video file found in a footage folder or one of its subfolders. */
export type FoundFile = { path: string; folderId: number };

export type SourceChange = { id: number; folderId: number | null; missing: Missing | null };

/**
 * What a scan changes about the sources clipper already has. A file found in a folder belongs to
 * that folder and is present. Any other source is present if its file exists, except one the user
 * removed, which stays missing until its folder or file is added back.
 */
export function reconcile(
	known: readonly KnownSource[],
	found: readonly FoundFile[],
	exists: (path: string) => boolean
): SourceChange[] {
	const folderOf = new Map(found.map((f) => [f.path, f.folderId]));
	const changes: SourceChange[] = [];
	for (const s of known) {
		const folderId = folderOf.get(s.path);
		const next: SourceChange =
			folderId !== undefined
				? { id: s.id, folderId, missing: null }
				: { id: s.id, folderId: s.folderId, missing: s.missing === 'removed' ? 'removed' : exists(s.path) ? null : 'gone' };
		if (next.folderId !== s.folderId || next.missing !== s.missing) changes.push(next);
	}
	return changes;
}
