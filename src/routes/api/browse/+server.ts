import { error, json } from '@sveltejs/kit';
import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { expandHome, visibleEntries, type BrowseMode, type Entry, type Listing } from '$lib/browse';
import type { RequestHandler } from './$types';

const isDir = async (path: string) => (await stat(path).catch(() => null))?.isDirectory() ?? false;

/** A symlink (such as each volume in /Volumes) counts as what it points to. */
async function toEntry(dir: string, d: Dirent): Promise<Entry> {
	const path = join(dir, d.name);
	const target = d.isSymbolicLink() ? await stat(path).catch(() => null) : d;
	return { name: d.name, path, kind: target?.isDirectory() ? 'dir' : 'file' };
}

async function shortcuts(): Promise<Listing['shortcuts']> {
	const home = homedir();
	const places = [{ label: 'Home', path: home }, ...['Desktop', 'Downloads', 'Movies'].map((label) => ({ label, path: join(home, label) }))];
	const volumes = (await readdir('/Volumes').catch(() => [] as string[])).filter((name) => !name.startsWith('.'));
	const all = [...places, ...volumes.map((name) => ({ label: name, path: join('/Volumes', name) }))];
	const exists = await Promise.all(all.map((s) => isDir(s.path)));
	return all.filter((_, i) => exists[i]);
}

/** Lists a folder on this Mac for the folder browser. A path to a file lists its folder with the file selected. */
export const GET: RequestHandler = async ({ url }) => {
	const mode: BrowseMode = url.searchParams.get('mode') === 'file' ? 'file' : 'folder';
	const asked = expandHome(url.searchParams.get('path')?.trim() || homedir(), homedir());
	if (!isAbsolute(asked)) error(400, 'Enter a full path, starting with / or ~');
	let path = resolve(asked);
	const info = await stat(path).catch(() => null);
	if (!info) error(404, `${path} doesn't exist`);
	let selected: string | null = null;
	if (!info.isDirectory()) {
		selected = path;
		path = dirname(path);
	}
	const dirents = await readdir(path, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
		error(403, e.code === 'EPERM' || e.code === 'EACCES' ? `clipper isn't allowed to read ${path}` : `Couldn't read ${path}`);
	});
	const listing: Listing = {
		path,
		parent: path === '/' ? null : dirname(path),
		selected,
		entries: visibleEntries(await Promise.all(dirents.map((d) => toEntry(path, d))), mode),
		shortcuts: await shortcuts()
	};
	return json(listing);
};
