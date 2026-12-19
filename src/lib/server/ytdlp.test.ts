import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SongJob } from '../ytdlp.ts';
import type { Library } from './library.ts';
import { downloadSong, ensureYtdlp, updateYtdlp, ytdlpPath, ytdlpVersionPath } from './ytdlp.ts';

/** A stand-in for yt-dlp: prints what clipper reads and puts "Test Song.m4a" in the music folder, or fails with `error`. */
const fakeYtdlp = (version: string, error?: string) => `#!/bin/sh
[ "$1" = "--version" ] && { echo ${version}; exit 0; }
${error ? `echo "${error}" >&2; exit 1` : ''}
home=""
while [ $# -gt 0 ]; do
	case "$1" in -P) shift; case "$1" in home:*) home="\${1#home:}";; esac;; esac
	shift
done
echo "clipper-title Test Song"
echo "clipper-progress 50 100"
echo "clipper-progress 100 100"
[ -e "$home/Test Song.m4a" ] || printf song > "$home/Test Song.m4a"
echo "clipper-file $home/Test Song.m4a"
`;

type Release = { tag: string; script: string; sum?: string };

let server: Server;
let api: string;
let release: Release;
let binaryHits: number;
let root: string;
let lib: Library;

beforeEach(async () => {
	binaryHits = 0;
	server = createServer((req, res) => {
		const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		if (req.url === '/release') {
			const assets = [
				{ name: 'yt-dlp_macos', browser_download_url: `${base}/bin` },
				{ name: 'SHA2-256SUMS', browser_download_url: `${base}/sums` }
			];
			res.setHeader('content-type', 'application/json').end(JSON.stringify({ tag_name: release.tag, assets }));
		} else if (req.url === '/sums') res.end(`${release.sum ?? createHash('sha256').update(release.script).digest('hex')}  yt-dlp_macos\n`);
		else if (req.url === '/bin') {
			binaryHits++;
			res.end(release.script);
		} else res.writeHead(404).end();
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/release`;
	root = mkdtempSync(join(tmpdir(), 'clipper-ytdlp-'));
	mkdirSync(join(root, 'music'));
	lib = { root, music: join(root, 'music') } as Library;
});

afterEach(() => {
	server.close();
	rmSync(root, { recursive: true, force: true });
});

describe('ensureYtdlp', () => {
	it('installs the latest release, runnable, with its version beside it, and only once', async () => {
		release = { tag: '2026.12.12', script: fakeYtdlp('2026.12.12') };
		let fetched = 0;
		const path = await ensureYtdlp(lib, () => fetched++, { api });
		expect(path).toBe(join(root, 'tools', 'yt-dlp'));
		accessSync(path, constants.X_OK);
		expect(execFileSync(path, ['--version'], { encoding: 'utf8' }).trim()).toBe('2026.12.12');
		expect(readFileSync(ytdlpVersionPath(lib), 'utf8').trim()).toBe('2026.12.12');

		await ensureYtdlp(lib, () => fetched++, { api });
		expect([fetched, binaryHits]).toEqual([1, 1]);
	});

	it('refuses a download that doesn’t match its checksum and installs nothing', async () => {
		release = { tag: '2026.12.12', script: fakeYtdlp('2026.12.12'), sum: '0'.repeat(64) };
		await expect(ensureYtdlp(lib, () => {}, { api })).rejects.toThrow('didn’t match its checksum');
		expect(existsSync(ytdlpPath(lib))).toBe(false);
		expect(existsSync(join(root, 'tools')) ? readdirSync(join(root, 'tools')) : []).toEqual([]);
	});
});

describe('updateYtdlp', () => {
	it('installs only a release whose version differs', async () => {
		release = { tag: '2026.12.12', script: fakeYtdlp('2026.12.12') };
		await ensureYtdlp(lib, () => {}, { api });
		expect(await updateYtdlp(lib, { api })).toBe(false);
		expect(binaryHits).toBe(1);

		release = { tag: '2026.12.20', script: fakeYtdlp('2026.12.20') };
		expect(await updateYtdlp(lib, { api })).toBe(true);
		expect(execFileSync(ytdlpPath(lib), ['--version'], { encoding: 'utf8' }).trim()).toBe('2026.12.20');
		expect(readFileSync(ytdlpVersionPath(lib), 'utf8').trim()).toBe('2026.12.20');
	});
});

describe('downloadSong', () => {
	const url = 'https://www.youtube.com/watch?v=abcdefghijk';
	const download = (steps: SongJob[] = []) => downloadSong(lib, url, new AbortController().signal, (s) => steps.push(s), { api });

	it('gets yt-dlp on first use, reports the title and progress, and leaves only the song', async () => {
		release = { tag: '2026.12.12', script: fakeYtdlp('2026.12.12') };
		const steps: SongJob[] = [];
		expect(await download(steps)).toEqual({ file: 'Test Song.m4a', existed: false });
		expect(steps).toEqual([
			{ status: 'fetching', update: false },
			{ status: 'downloading', title: null, fraction: 0 },
			{ status: 'downloading', title: 'Test Song', fraction: 0 },
			{ status: 'downloading', title: 'Test Song', fraction: 0.5 },
			{ status: 'downloading', title: 'Test Song', fraction: 1 }
		]);
		expect(readdirSync(lib.music)).toEqual(['Test Song.m4a']);
	});

	it('says a song already there was there', async () => {
		release = { tag: '2026.12.12', script: fakeYtdlp('2026.12.12') };
		writeFileSync(join(lib.music, 'Test Song.m4a'), 'mine');
		expect(await download()).toEqual({ file: 'Test Song.m4a', existed: true });
		expect(readFileSync(join(lib.music, 'Test Song.m4a'), 'utf8')).toBe('mine');
	});

	it('updates yt-dlp once and tries again when yt-dlp itself fails', async () => {
		release = { tag: '2026.12.12', script: fakeYtdlp('2026.12.12', 'ERROR: [youtube] abcdefghijk: Unable to extract nsig function code') };
		await ensureYtdlp(lib, () => {}, { api });
		release = { tag: '2026.12.20', script: fakeYtdlp('2026.12.20') };
		const steps: SongJob[] = [];
		expect(await download(steps)).toEqual({ file: 'Test Song.m4a', existed: false });
		expect(steps).toContainEqual({ status: 'fetching', update: true });
		expect(readFileSync(ytdlpVersionPath(lib), 'utf8').trim()).toBe('2026.12.20');
	});

	it('fails with yt-dlp’s reason when no newer yt-dlp exists', async () => {
		release = { tag: '2026.12.12', script: fakeYtdlp('2026.12.12', 'ERROR: [youtube] abcdefghijk: Unable to extract nsig function code') };
		await expect(download()).rejects.toThrow('yt-dlp couldn’t get it: Unable to extract nsig function code');
		expect(binaryHits).toBe(1);
	});

	it('fails plainly on a private video, without updating', async () => {
		release = { tag: '2026.12.12', script: fakeYtdlp('2026.12.12', "ERROR: [youtube] abcdefghijk: Private video. Sign in if you've been granted access to this video") };
		await ensureYtdlp(lib, () => {}, { api });
		release = { tag: '2026.12.20', script: fakeYtdlp('2026.12.20') };
		await expect(download()).rejects.toThrow('That video is private.');
		expect(readFileSync(ytdlpVersionPath(lib), 'utf8').trim()).toBe('2026.12.12');
		expect(readdirSync(lib.music)).toEqual([]);
	});
});
