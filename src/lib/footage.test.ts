import { describe, expect, it } from 'vitest';
import { reconcile, type KnownSource } from './footage.ts';

const source = (id: number, path: string, folderId: number | null, missing: KnownSource['missing'] = null): KnownSource => ({
	id,
	path,
	folderId,
	missing
});
const onDisk = (...paths: string[]) => (path: string) => paths.includes(path);

describe('reconcile', () => {
	it('changes nothing when every file is where it was', () => {
		const known = [source(1, '/raw/a.MP4', 1), source(2, '/Movies/b.mov', null)];
		expect(reconcile(known, [{ path: '/raw/a.MP4', folderId: 1 }], onDisk('/raw/a.MP4', '/Movies/b.mov'))).toEqual([]);
	});

	it('marks a file that is no longer on disk as gone, and clears it when it is back', () => {
		const known = [source(1, '/raw/a.MP4', 1), source(2, '/Movies/b.mov', null)];
		expect(reconcile(known, [], onDisk())).toEqual([
			{ id: 1, folderId: 1, missing: 'gone' },
			{ id: 2, folderId: null, missing: 'gone' }
		]);
		const gone = [source(1, '/raw/a.MP4', 1, 'gone'), source(2, '/Movies/b.mov', null, 'gone')];
		expect(reconcile(gone, [{ path: '/raw/a.MP4', folderId: 1 }], onDisk('/raw/a.MP4', '/Movies/b.mov'))).toEqual([
			{ id: 1, folderId: 1, missing: null },
			{ id: 2, folderId: null, missing: null }
		]);
	});

	it('keeps a removed source missing while its file is still on disk', () => {
		expect(reconcile([source(1, '/raw/a.MP4', null, 'removed')], [], onDisk('/raw/a.MP4'))).toEqual([]);
	});

	it('brings a removed source back when its folder is added again', () => {
		expect(reconcile([source(1, '/raw/a.MP4', null, 'removed')], [{ path: '/raw/a.MP4', folderId: 7 }], onDisk('/raw/a.MP4'))).toEqual([
			{ id: 1, folderId: 7, missing: null }
		]);
	});

	it('moves a file added on its own into a folder that holds it', () => {
		expect(reconcile([source(1, '/Movies/b.mov', null)], [{ path: '/Movies/b.mov', folderId: 3 }], onDisk('/Movies/b.mov'))).toEqual([
			{ id: 1, folderId: 3, missing: null }
		]);
	});
});
