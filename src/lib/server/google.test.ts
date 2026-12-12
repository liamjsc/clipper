import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { channelTitle, exchangeCode, googleAt, GoogleError, pkce, refreshAccess, revokeToken, signInUrl, uploadVideo, type Auth } from './google.ts';
import { startGoogleMock, type GoogleMock, type MockOptions } from './google-mock.ts';

const client = { clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' };
const redirectUri = 'http://127.0.0.1:5174/api/youtube/callback';
const meta = { title: 'Thursday run highlights', description: 'Highlights from Thursday, July 9, 2026.', privacy: 'unlisted' as const };

let mock: GoogleMock;
async function start(o: MockOptions = {}) {
	mock = await startGoogleMock(o);
	return googleAt(mock.url);
}
afterEach(() => mock?.close());

/** Signs in the way a browser would: open the sign-in URL, follow the redirect, read the code. */
async function signIn(g: ReturnType<typeof googleAt>, challenge: string) {
	const res = await fetch(signInUrl(g, { clientId: client.clientId, redirectUri, challenge, state: 'state-1' }), { redirect: 'manual' });
	return new URL(res.headers.get('location')!);
}

describe('connecting', () => {
	it('signs in with PKCE, trades the code for tokens, and reads the channel', async () => {
		const g = await start({ channel: 'Liam S' });
		const { verifier, challenge } = pkce();
		const back = await signIn(g, challenge);
		expect(back.origin + back.pathname).toBe(redirectUri);
		expect(back.searchParams.get('state')).toBe('state-1');

		const { access, refreshToken } = await exchangeCode(g, client, { code: back.searchParams.get('code')!, verifier, redirectUri });
		expect(mock.refreshTokens.has(refreshToken)).toBe(true);
		expect(access.expiresAt).toBeGreaterThan(Date.now());
		expect(await channelTitle(g, access.token)).toBe('Liam S');
	});

	it('asks for upload and read-only scopes and S256, offline', async () => {
		const g = await start();
		const url = new URL(signInUrl(g, { clientId: client.clientId, redirectUri, challenge: 'c', state: 's' }));
		expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly');
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		expect(url.searchParams.get('access_type')).toBe('offline');
	});

	it('refuses a code without its verifier, and a wrong client', async () => {
		const g = await start();
		const back = await signIn(g, pkce().challenge);
		await expect(exchangeCode(g, client, { code: back.searchParams.get('code')!, verifier: pkce().verifier, redirectUri })).rejects.toMatchObject({ kind: 'expired' });
		await expect(refreshAccess(g, { ...client, clientSecret: 'wrong' }, 'r')).rejects.toMatchObject({ kind: 'client' });
	});

	it('passes the user’s Cancel back to the redirect', async () => {
		const g = await start({ deny: true });
		const back = await signIn(g, pkce().challenge);
		expect(back.searchParams.get('error')).toBe('access_denied');
		expect(back.searchParams.get('code')).toBeNull();
	});
});

describe('refreshAccess', () => {
	it('gets a new access token from the refresh token, and says to reconnect once it is revoked', async () => {
		const g = await start();
		const { verifier, challenge } = pkce();
		const back = await signIn(g, challenge);
		const { refreshToken } = await exchangeCode(g, client, { code: back.searchParams.get('code')!, verifier, redirectUri });

		const access = await refreshAccess(g, client, refreshToken);
		expect(await channelTitle(g, access.token)).toBe('Mock Channel');

		expect(await revokeToken(g, refreshToken)).toBe(true);
		const expired = await refreshAccess(g, client, refreshToken).catch((e) => e);
		expect(expired).toBeInstanceOf(GoogleError);
		expect(expired.kind).toBe('expired');
		expect(expired.message).toBe('The YouTube sign-in expired or was revoked. Connect again in Settings.');
	});
});

describe('uploadVideo', () => {
	let dir: string;
	let path: string;
	const size = 1024 * 1024 + 12345;
	const bytes = randomBytes(size);
	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), 'clipper-upload-test-'));
		path = join(dir, 'reel.mp4');
		writeFileSync(path, bytes);
		return () => rmSync(dir, { recursive: true, force: true });
	});

	/** Signs in and returns an Auth that refreshes like clipper does, counting fresh tokens. */
	async function connected(g: ReturnType<typeof googleAt>) {
		const { verifier, challenge } = pkce();
		const back = await signIn(g, challenge);
		const { access, refreshToken } = await exchangeCode(g, client, { code: back.searchParams.get('code')!, verifier, redirectUri });
		let token = access.token;
		const refreshes: number[] = [];
		const auth: Auth = async (fresh) => {
			if (fresh) {
				token = (await refreshAccess(g, client, refreshToken)).token;
				refreshes.push(1);
			}
			return token;
		};
		return { auth, refreshes };
	}

	const upload = (g: ReturnType<typeof googleAt>, auth: Auth, progress: number[] = [], signal = new AbortController().signal) =>
		uploadVideo(g, auth, { path, size, meta, signal, onProgress: (f) => progress.push(f), chunkBytes: 256 * 1024, backoffMs: 1 });

	it('sends every byte in 256 KiB chunks with the metadata, and reports progress to 1', async () => {
		const g = await start();
		const { auth } = await connected(g);
		const progress: number[] = [];
		const video = await upload(g, auth, progress);

		expect(mock.videos).toHaveLength(1);
		expect(mock.videos[0].bytes.equals(bytes)).toBe(true);
		expect(mock.videos[0].meta).toEqual({
			snippet: { title: 'Thursday run highlights', description: 'Highlights from Thursday, July 9, 2026.', categoryId: '17' },
			status: { privacyStatus: 'unlisted', selfDeclaredMadeForKids: false }
		});
		expect(video).toEqual({ id: mock.videos[0].id, privacy: 'unlisted' });
		expect(progress.at(-1)).toBe(1);
		expect(progress.every((f, i) => i === 0 || f >= progress[i - 1])).toBe(true);
		const opened = mock.requests.find((r) => r.method === 'POST' && r.path === '/upload/youtube/v3/videos')!;
		expect(opened.headers['x-upload-content-length']).toBe(String(size));
		expect(opened.headers['x-upload-content-type']).toBe('video/mp4');
	});

	it('asks how much arrived after a 503 that kept half a chunk, and goes on from there', async () => {
		const g = await start({ dropChunks: [1, 3] });
		const { auth } = await connected(g);
		await upload(g, auth);

		expect(mock.videos[0].bytes.equals(bytes)).toBe(true);
		const asks = mock.requests.filter((r) => r.method === 'PUT' && r.headers['content-range'] === `bytes */${size}`);
		expect(asks).toHaveLength(2);
		expect(asks.every((r) => r.headers['content-length'] === '0')).toBe(true);
		const resumed = mock.requests.filter((r) => r.method === 'PUT').map((r) => r.headers['content-range']);
		expect(resumed).toContain(`bytes ${384 * 1024}-${640 * 1024 - 1}/${size}`);
		expect(resumed).toContain(`bytes ${768 * 1024}-${1024 * 1024 - 1}/${size}`);
	});

	it('gets a fresh token when the access token expires mid-upload', async () => {
		const g = await start();
		const { auth, refreshes } = await connected(g);
		const expire = (f: number) => f > 0 && refreshes.length === 0 && mock.expireAccessTokens();
		await uploadVideo(g, auth, { path, size, meta, signal: new AbortController().signal, onProgress: expire, chunkBytes: 256 * 1024, backoffMs: 1 });
		expect(refreshes).toHaveLength(1);
		expect(mock.videos[0].bytes.equals(bytes)).toBe(true);
	});

	it('reports what YouTube set when it overrides the privacy, as for an unverified project', async () => {
		const g = await start({ forcePrivacy: 'private' });
		const { auth } = await connected(g);
		expect((await upload(g, auth)).privacy).toBe('private');
	});

	it('stops when aborted', async () => {
		const g = await start();
		const { auth } = await connected(g);
		const stop = new AbortController();
		const run = uploadVideo(g, auth, { path, size, meta, signal: stop.signal, onProgress: (f) => f > 0.3 && stop.abort(), chunkBytes: 256 * 1024 });
		await expect(run).rejects.toThrow();
		expect(mock.videos).toHaveLength(0);
	});
});
