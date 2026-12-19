import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { isMusicFile } from '../music.ts';
import { checksumFor, NO_NETWORK, parseRelease, readLine, songFailure, YTDLP_ASSET, ytdlpArgs, type SongJob, type YtdlpRelease } from '../ytdlp.ts';
import { FFMPEG, type Library } from './library.ts';
import { listSongs } from './music.ts';

const YTDLP_RELEASE_API = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';

type Root = Pick<Library, 'root'>;
/** Where to ask for the latest release, so tests can serve their own. */
export type Fetching = { api?: string; signal?: AbortSignal };

const toolsDir = (lib: Root) => join(lib.root, 'tools');
export const ytdlpPath = (lib: Root) => join(toolsDir(lib), 'yt-dlp');
export const ytdlpVersionPath = (lib: Root) => join(toolsDir(lib), 'yt-dlp.version');

async function get(url: string, o: Fetching, what: string): Promise<Response> {
	const res = await fetch(url, { headers: { 'user-agent': 'clipper' }, signal: o.signal }).catch((e) => {
		throw o.signal?.aborted ? e : new Error(NO_NETWORK);
	});
	if (!res.ok) throw new Error(`GitHub didn’t give clipper ${what} (${res.status}). Try again later.`);
	return res;
}

async function latestRelease(o: Fetching): Promise<YtdlpRelease> {
	const release = parseRelease(await (await get(o.api ?? YTDLP_RELEASE_API, o, 'yt-dlp’s latest release')).json());
	if (!release) throw new Error('yt-dlp’s latest release on GitHub has no macOS download.');
	return release;
}

/** Downloads the release's macOS binary, checks it against the release's SHA-256 sums, and puts it in place with its version. */
async function install(lib: Root, release: YtdlpRelease, o: Fetching): Promise<void> {
	const expected = checksumFor(await (await get(release.sums, o, 'yt-dlp’s checksums')).text(), YTDLP_ASSET);
	if (!expected) throw new Error(`yt-dlp ${release.tag} lists no checksum for ${YTDLP_ASSET}.`);
	const bytes = Buffer.from(await (await get(release.binary, o, 'yt-dlp')).arrayBuffer());
	if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('The yt-dlp download didn’t match its checksum. Try again.');
	await mkdir(toolsDir(lib), { recursive: true });
	const part = join(toolsDir(lib), `.yt-dlp.${randomUUID()}.part`);
	try {
		await writeFile(part, bytes, { mode: 0o755, flag: 'wx' });
		await rename(part, ytdlpPath(lib));
	} finally {
		await rm(part, { force: true });
	}
	await writeFile(ytdlpVersionPath(lib), `${release.tag}\n`);
}

/** Puts the latest yt-dlp in the library's tools folder unless one is there, calling `fetching` first. Returns its path. */
export async function ensureYtdlp(lib: Root, fetching: () => void = () => {}, o: Fetching = {}): Promise<string> {
	const path = ytdlpPath(lib);
	if (await stat(path).catch(() => null)) return path;
	fetching();
	await install(lib, await latestRelease(o), o);
	return path;
}

/** Installs GitHub's latest yt-dlp over the one there when its version differs. True when it did. */
export async function updateYtdlp(lib: Root, o: Fetching = {}): Promise<boolean> {
	const release = await latestRelease(o);
	const installed = (await readFile(ytdlpVersionPath(lib), 'utf8').catch(() => '')).trim();
	if (release.tag === installed) return false;
	await install(lib, release, o);
	return true;
}

/** The Node that runs clipper, which yt-dlp runs YouTube's challenges in. In the Mac app it is Electron's own binary, run as Node. */
const NODE_ENV = process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {};

type Child = ReturnType<typeof spawn>;
const live = new Set<Child>();
process.once('exit', () => {
	for (const child of live) child.kill();
});

type Run = { ok: true; path: string } | { ok: false; stderr: string };

/** One yt-dlp run. Its partial files stay in a hidden folder in `music/`, which goes whatever happens. */
async function runYtdlp(lib: Library, bin: string, url: string, signal: AbortSignal, progress: (s: SongJob) => void): Promise<Run> {
	const temp = join(lib.music, `.youtube-${randomUUID()}`);
	const args = ytdlpArgs({ url, music: lib.music, temp, cache: join(toolsDir(lib), 'cache'), ffmpeg: FFMPEG.includes('/') ? FFMPEG : null, node: process.execPath });
	try {
		return await new Promise<Run>((resolve) => {
			const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...NODE_ENV }, signal });
			live.add(child);
			let title: string | null = null;
			let path = '';
			let stderr = '';
			createInterface({ input: child.stdout! }).on('line', (text) => {
				const line = readLine(text);
				if (line?.kind === 'title') progress({ status: 'downloading', title: (title = line.title), fraction: 0 });
				else if (line?.kind === 'progress' && title !== null) progress({ status: 'downloading', title, fraction: line.fraction });
				else if (line?.kind === 'file') path = line.path;
			});
			child.stderr!.setEncoding('utf8').on('data', (chunk: string) => {
				stderr = (stderr + chunk).slice(-8000);
			});
			child.on('error', (e) => {
				stderr += `\nERROR: ${e.message}`;
			});
			child.on('close', (code) => {
				live.delete(child);
				resolve(code === 0 && path ? { ok: true, path } : { ok: false, stderr: stderr || `ERROR: yt-dlp exited with ${code}` });
			});
		});
	} finally {
		await rm(temp, { recursive: true, force: true });
	}
}

/**
 * Downloads a YouTube video's audio into the library's music folder as an m4a and returns the
 * song's file name. A song of that name already there is the result, with nothing downloaded.
 * When yt-dlp itself fails, as old versions do once YouTube changes, it updates yt-dlp once and
 * tries once more. `url` is a watch URL from `parseVideoUrl`.
 */
export async function downloadSong(
	lib: Library,
	url: string,
	signal: AbortSignal,
	progress: (s: SongJob) => void,
	o: Fetching = {}
): Promise<{ file: string; existed: boolean }> {
	const bin = await ensureYtdlp(lib, () => progress({ status: 'fetching', update: false }), { ...o, signal });
	const before = new Set(await listSongs(lib));
	progress({ status: 'downloading', title: null, fraction: 0 });
	let run = await runYtdlp(lib, bin, url, signal, progress);
	if (!run.ok && !signal.aborted && songFailure(run.stderr).kind === 'ytdlp') {
		progress({ status: 'fetching', update: true });
		if (await updateYtdlp(lib, { ...o, signal }).catch(() => false)) {
			progress({ status: 'downloading', title: null, fraction: 0 });
			run = await runYtdlp(lib, bin, url, signal, progress);
		}
	}
	signal.throwIfAborted();
	if (!run.ok) throw new Error(songFailure(run.stderr).message);
	const file = basename(run.path);
	if (!isMusicFile(file)) throw new Error(`yt-dlp saved ${file}, which isn’t a song clipper can use.`);
	return { file, existed: before.has(file) };
}
