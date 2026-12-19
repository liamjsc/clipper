import { formatBytes } from './format.ts';
import { isVideoFile } from './gopro.ts';

/** A file the user dropped or picked, before any of it is sent. */
export type Offered = { name: string; size: number };

export type Verdict =
	| { kind: 'ok' }
	| { kind: 'refused'; reason: string }
	/** clipper has it already, so it is skipped. */
	| { kind: 'have'; reason: string };

export type Checked = Offered & { verdict: Verdict };
export type UploadCheck = { files: Checked[]; neededBytes: number; freeBytes: number; fits: boolean; problem: string | null };

/** Space left free on the library's disk after every copy. */
export const SPARE_BYTES = 1e9;

/**
 * Which offered files to copy into `raw/`. `known` is every source clipper has, each `offline` when
 * its file is not at its path, `inRaw` the size of each file already in `raw/`, and `freeBytes` the
 * space on the library's disk. Only video files clipper can scan are taken, a file it already has
 * is skipped, a different file with a name a source has (whatever the case) is refused, since the
 * name is a video's key, and nothing is copied unless every file that would be fits with
 * `SPARE_BYTES` left over. A file with the name and size of an offline source is copied, which
 * puts that source's file back.
 */
export function checkUploads(
	offered: readonly Offered[],
	known: readonly { fileName: string; sizeBytes: number; offline: boolean }[],
	inRaw: ReadonlyMap<string, number>,
	freeBytes: number
): UploadCheck {
	const seen = new Set<string>();
	const files = offered.map((f): Checked => {
		const verdict = ((): Verdict => {
			if (/[/\\]/.test(f.name) || !isVideoFile(f.name)) return { kind: 'refused', reason: 'Not a video clipper reads. It takes .mp4 and .mov files.' };
			if (!Number.isInteger(f.size) || f.size <= 0) return { kind: 'refused', reason: 'The file is empty.' };
			if (seen.has(f.name)) return { kind: 'have', reason: 'Listed twice. It is copied once.' };
			const named = known.find((k) => k.fileName.toLowerCase() === f.name.toLowerCase());
			const putBack = named?.offline === true && named.sizeBytes === f.size;
			if (named?.sizeBytes === f.size && !putBack) return { kind: 'have', reason: 'Already in the library.' };
			if (named && !putBack) return { kind: 'refused', reason: `The library already has a different video named ${named.fileName}. Rename this one and try again.` };
			const there = inRaw.get(f.name);
			if (there === f.size) return { kind: 'have', reason: 'Already in the library’s raw folder.' };
			if (there !== undefined) return { kind: 'refused', reason: 'The raw folder already has a different file with this name. Rename this one and try again.' };
			return { kind: 'ok' };
		})();
		if (verdict.kind === 'ok') seen.add(f.name);
		return { ...f, verdict };
	});
	const neededBytes = files.reduce((n, f) => n + (f.verdict.kind === 'ok' ? f.size : 0), 0);
	const fits = neededBytes === 0 || neededBytes + SPARE_BYTES <= freeBytes;
	const problem = fits
		? null
		: `These videos need ${formatBytes(neededBytes)}, and the library’s disk has ${formatBytes(freeBytes)} free. clipper keeps ${formatBytes(SPARE_BYTES)} spare. Free some space or choose fewer videos.`;
	return { files, neededBytes, freeBytes, fits, problem };
}
