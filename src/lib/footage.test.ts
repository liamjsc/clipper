import { describe, expect, it } from 'vitest';
import { reconcile, toMeasure, type FoundFile, type KnownSource } from './footage.ts';

const GB = 1e9;
const source = (id: number, path: string, folderId: number | null, missing: KnownSource['missing'] = null, sizeBytes = 4 * GB, durationS = 530.53): KnownSource => ({
	id,
	path,
	fileName: path.slice(path.lastIndexOf('/') + 1),
	folderId,
	missing,
	sizeBytes,
	durationS
});
const file = (path: string, folderId: number, sizeBytes = 4 * GB): FoundFile => ({ path, folderId, sizeBytes });
const onDisk = (...paths: string[]) => (path: string) => paths.includes(path);

describe('reconcile', () => {
	it('changes nothing when every file is where it was', () => {
		const known = [source(1, '/raw/a.MP4', 1), source(2, '/Movies/b.mov', null)];
		expect(reconcile(known, [file('/raw/a.MP4', 1)], onDisk('/raw/a.MP4', '/Movies/b.mov'))).toEqual({ changes: [], fresh: [], skipped: [] });
	});

	it('marks a file that is no longer on disk as gone, and clears it when it is back at its old path', () => {
		const known = [source(1, '/raw/a.MP4', 1), source(2, '/Movies/b.mov', null)];
		expect(reconcile(known, [], onDisk()).changes).toEqual([
			{ id: 1, path: '/raw/a.MP4', folderId: 1, missing: 'gone' },
			{ id: 2, path: '/Movies/b.mov', folderId: null, missing: 'gone' }
		]);
		const gone = [source(1, '/raw/a.MP4', 1, 'gone'), source(2, '/Movies/b.mov', null, 'gone')];
		expect(reconcile(gone, [file('/raw/a.MP4', 1)], onDisk('/raw/a.MP4', '/Movies/b.mov'))).toEqual({
			changes: [
				{ id: 1, path: '/raw/a.MP4', folderId: 1, missing: null },
				{ id: 2, path: '/Movies/b.mov', folderId: null, missing: null }
			],
			fresh: [],
			skipped: []
		});
	});

	it('keeps a removed source missing while its file is still on disk', () => {
		expect(reconcile([source(1, '/raw/a.MP4', null, 'removed')], [], onDisk('/raw/a.MP4')).changes).toEqual([]);
	});

	it('brings a removed source back when its folder is added again', () => {
		expect(reconcile([source(1, '/raw/a.MP4', null, 'removed')], [file('/raw/a.MP4', 7)], onDisk('/raw/a.MP4')).changes).toEqual([
			{ id: 1, path: '/raw/a.MP4', folderId: 7, missing: null }
		]);
	});

	it('moves a file added on its own into a folder that holds it', () => {
		expect(reconcile([source(1, '/Movies/b.mov', null)], [file('/Movies/b.mov', 3)], onDisk('/Movies/b.mov')).changes).toEqual([
			{ id: 1, path: '/Movies/b.mov', folderId: 3, missing: null }
		]);
	});

	it('imports files with names no source has, the first of two with one name', () => {
		const found = [file('/raw/a.MP4', 1), file('/raw/b.MP4', 1), file('/raw/x/B.mp4', 1)];
		expect(reconcile([], found, onDisk('/raw/a.MP4', '/raw/b.MP4', '/raw/x/B.mp4'))).toEqual({
			changes: [],
			fresh: [file('/raw/a.MP4', 1), file('/raw/b.MP4', 1)],
			skipped: [{ fileName: 'B.mp4', error: 'another video with this name is already in the library, at /raw/b.MP4' }]
		});
	});
});

describe('reconcile: a file back at a new path', () => {
	const gone = source(1, '/raw/GX010097.MP4', 1, 'gone');

	it('reattaches a source to its file in a subfolder, whatever the case of its name', () => {
		const back = file('/raw/x/y/gx010097.mp4', 1);
		expect(reconcile([gone], [back], onDisk(back.path))).toEqual({
			changes: [{ id: 1, path: '/raw/x/y/gx010097.mp4', folderId: 1, missing: null }],
			fresh: [],
			skipped: []
		});
	});

	it('reattaches a source whose file moved since the last scan, before it was marked gone', () => {
		const moved = source(1, '/raw/GX010097.MP4', 1, null);
		expect(reconcile([moved], [file('/raw/night/GX010097.MP4', 1)], onDisk('/raw/night/GX010097.MP4')).changes).toEqual([
			{ id: 1, path: '/raw/night/GX010097.MP4', folderId: 1, missing: null }
		]);
	});

	it('reattaches a source to a file in another footage folder', () => {
		expect(reconcile([gone], [file('/Volumes/T7/GX010097.MP4', 4)], onDisk('/Volumes/T7/GX010097.MP4')).changes).toEqual([
			{ id: 1, path: '/Volumes/T7/GX010097.MP4', folderId: 4, missing: null }
		]);
	});

	it('reattaches a file of another size when its length is within 0.1 s of the source’s', () => {
		const back = file('/raw/x/GX010097.MP4', 1, 3.9 * GB);
		expect(toMeasure([gone], [back], onDisk(back.path))).toEqual([back]);
		expect(reconcile([gone], [back], onDisk(back.path), new Map([[back.path, 530.6]])).changes).toEqual([
			{ id: 1, path: '/raw/x/GX010097.MP4', folderId: 1, missing: null }
		]);
	});

	it('skips a different file with the name, and imports nothing', () => {
		const other = file('/raw/x/GX010097.MP4', 1, 1.2 * GB);
		const result = reconcile([gone], [other], onDisk(other.path), new Map([[other.path, 160.2]]));
		expect(result).toEqual({
			changes: [],
			fresh: [],
			skipped: [{ fileName: 'GX010097.MP4', error: 'a different file with this name is in the library, last seen at /raw/GX010097.MP4' }]
		});
	});

	it('skips a file of another size that has no length, since its probe failed', () => {
		const other = file('/raw/x/GX010097.MP4', 1, 1.2 * GB);
		expect(reconcile([gone], [other], onDisk(other.path)).changes).toEqual([]);
	});

	it('takes the first of two copies back at once and reports the second', () => {
		const first = file('/raw/a/GX010097.MP4', 1);
		const second = file('/raw/b/GX010097.MP4', 1);
		expect(reconcile([gone], [first, second], onDisk(first.path, second.path))).toEqual({
			changes: [{ id: 1, path: '/raw/a/GX010097.MP4', folderId: 1, missing: null }],
			fresh: [],
			skipped: [{ fileName: 'GX010097.MP4', error: 'another video with this name is already in the library, at /raw/a/GX010097.MP4' }]
		});
	});

	it('takes a later copy when the first is a different file', () => {
		const wrong = file('/raw/a/GX010097.MP4', 1, 1.2 * GB);
		const right = file('/raw/b/GX010097.MP4', 1);
		const result = reconcile([gone], [wrong, right], onDisk(wrong.path, right.path), new Map([[wrong.path, 160.2]]));
		expect(result.changes).toEqual([{ id: 1, path: '/raw/b/GX010097.MP4', folderId: 1, missing: null }]);
		expect(result.skipped.map((s) => s.error)).toEqual(['a different file with this name is in the library, last seen at /raw/GX010097.MP4']);
	});

	it('never touches a source whose file is still at its path', () => {
		const here = source(1, '/raw/GX010097.MP4', 1);
		const copy = file('/raw/x/GX010097.MP4', 1);
		expect(toMeasure([here], [file(here.path, 1), copy], onDisk(here.path, copy.path))).toEqual([]);
		expect(reconcile([here], [file(here.path, 1), copy], onDisk(here.path, copy.path))).toEqual({
			changes: [],
			fresh: [],
			skipped: [{ fileName: 'GX010097.MP4', error: 'another video with this name is already in the library, at /raw/GX010097.MP4' }]
		});
	});

	it('takes the copy at the old path when another copy is in a subfolder', () => {
		const old = file('/raw/GX010097.MP4', 1);
		const copy = file('/raw/x/GX010097.MP4', 1);
		const result = reconcile([gone], [copy, old], onDisk(old.path, copy.path));
		expect(result.changes).toEqual([{ id: 1, path: '/raw/GX010097.MP4', folderId: 1, missing: null }]);
		expect(result.skipped.map((s) => s.fileName)).toEqual(['GX010097.MP4']);
	});

	it('reattaches a removed source whose file is gone when the file turns up in a footage folder', () => {
		const removed = source(1, '/Volumes/Old/GX010097.MP4', null, 'removed');
		expect(reconcile([removed], [file('/raw/GX010097.MP4', 1)], onDisk('/raw/GX010097.MP4')).changes).toEqual([
			{ id: 1, path: '/raw/GX010097.MP4', folderId: 1, missing: null }
		]);
	});

	it('measures only files of another size than the source they may be', () => {
		const same = file('/raw/x/GX010097.MP4', 1);
		const fresh = file('/raw/x/GX010098.MP4', 1, 2 * GB);
		expect(toMeasure([gone], [same, fresh], onDisk(same.path, fresh.path))).toEqual([]);
	});
});
