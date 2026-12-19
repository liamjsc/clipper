import { describe, expect, it } from 'vitest';
import { checkUploads } from './upload.ts';

const GB = 1e9;
const known = [{ fileName: 'GX010100.mp4', sizeBytes: 1_420_445_534, offline: false }];
const inRaw = new Map([
	['GX010100.mp4', 1_420_445_534],
	['GX010042.MP4', 129_874_585]
]);

describe('checkUploads', () => {
	it('takes new videos and adds up their size', () => {
		const c = checkUploads(
			[
				{ name: 'GX010103.MP4', size: 2 * GB },
				{ name: 'IMG_0042.mov', size: GB }
			],
			known,
			inRaw,
			10 * GB
		);
		expect(c.files.map((f) => f.verdict.kind)).toEqual(['ok', 'ok']);
		expect(c.neededBytes).toBe(3 * GB);
		expect(c.fits).toBe(true);
		expect(c.problem).toBeNull();
	});

	it('refuses files that are not videos clipper reads', () => {
		const c = checkUploads(
			[
				{ name: 'notes.txt', size: 10 },
				{ name: 'GL010100.LRV', size: 10 },
				{ name: '.GX010100.mp4', size: 10 },
				{ name: '../x.mp4', size: 10 },
				{ name: 'empty.mp4', size: 0 }
			],
			[],
			new Map(),
			10 * GB
		);
		expect(c.files.map((f) => f.verdict.kind)).toEqual(['refused', 'refused', 'refused', 'refused', 'refused']);
		expect(c.files[0].verdict).toEqual({ kind: 'refused', reason: 'Not a video clipper reads. It takes .mp4 and .mov files.' });
		expect(c.neededBytes).toBe(0);
	});

	it('skips a video clipper already has, or one listed twice', () => {
		const c = checkUploads(
			[
				{ name: 'GX010100.mp4', size: 1_420_445_534 },
				{ name: 'GX010042.MP4', size: 129_874_585 },
				{ name: 'GX010103.MP4', size: GB },
				{ name: 'GX010103.MP4', size: GB }
			],
			known,
			inRaw,
			10 * GB
		);
		expect(c.files.map((f) => f.verdict.kind)).toEqual(['have', 'have', 'ok', 'have']);
		expect(c.neededBytes).toBe(GB);
	});

	it('refuses a different video with a name the library has, whatever the case', () => {
		const c = checkUploads(
			[
				{ name: 'gx010100.MP4', size: 5 },
				{ name: 'gx010100.MP4', size: 1_420_445_534 }
			],
			known,
			new Map(),
			10 * GB
		);
		expect(c.files.map((f) => f.verdict)).toEqual([
			{ kind: 'refused', reason: 'The library already has a different video named GX010100.mp4. Rename this one and try again.' },
			{ kind: 'have', reason: 'Already in the library.' }
		]);
	});

	it('copies the file of a video that is not on this disk back in, and refuses another file with its name', () => {
		const offline = [{ fileName: 'GX010100.mp4', sizeBytes: 1_420_445_534, offline: true }];
		const c = checkUploads(
			[
				{ name: 'GX010100.mp4', size: 1_420_445_534 },
				{ name: 'gx010100.mp4', size: 5 }
			],
			offline,
			new Map(),
			10 * GB
		);
		expect(c.files.map((f) => f.verdict)).toEqual([
			{ kind: 'ok' },
			{ kind: 'refused', reason: 'The library already has a different video named GX010100.mp4. Rename this one and try again.' }
		]);
		expect(c.neededBytes).toBe(1_420_445_534);
	});

	it('refuses a different file with a name the raw folder already has', () => {
		const c = checkUploads([{ name: 'GX010042.MP4', size: 5 }], [], inRaw, 10 * GB);
		expect(c.files[0].verdict.kind).toBe('refused');
	});

	it('copies nothing unless it all fits with 1 GB to spare', () => {
		const offered = [{ name: 'GX010103.MP4', size: 3 * GB }];
		expect(checkUploads(offered, [], new Map(), 4 * GB).fits).toBe(true);
		const full = checkUploads(offered, [], new Map(), 4 * GB - 1);
		expect(full.fits).toBe(false);
		expect(full.problem).toBe(
			'These videos need 3.00 GB, and the library’s disk has 4.00 GB free. clipper keeps 1.00 GB spare. Free some space or choose fewer videos.'
		);
	});
});
