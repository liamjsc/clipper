import { createHash, randomBytes } from 'node:crypto';
import { open } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import type { YouTubeClient } from '../settings.ts';
import { nextByte, videoResource, type VideoMeta } from '../youtube.ts';

/**
 * Google's OAuth and YouTube endpoints. Every call takes them as an argument, so the tests and
 * `CLIPPER_GOOGLE` can point them at the mock in `google-mock.ts`.
 */
export type Google = { auth: string; token: string; revoke: string; api: string; upload: string };

export const GOOGLE: Google = {
	auth: 'https://accounts.google.com/o/oauth2/v2/auth',
	token: 'https://oauth2.googleapis.com/token',
	revoke: 'https://oauth2.googleapis.com/revoke',
	api: 'https://www.googleapis.com/youtube/v3',
	upload: 'https://www.googleapis.com/upload/youtube/v3'
};

/** The same endpoints under one base URL, as the mock serves them. */
export function googleAt(base: string): Google {
	return { auth: `${base}/o/oauth2/v2/auth`, token: `${base}/token`, revoke: `${base}/revoke`, api: `${base}/youtube/v3`, upload: `${base}/upload/youtube/v3` };
}

/** Upload videos, and read the channel's name to show "Connected as". */
export const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];

/**
 * A Google call that failed, with a message for the user. `expired`: the refresh token no longer
 * works, so the user connects again. `client`: Google refuses the client ID and secret.
 */
export class GoogleError extends Error {
	constructor(
		message: string,
		readonly kind: 'expired' | 'client' | 'other' = 'other'
	) {
		super(message);
	}
}

/** A PKCE pair. The verifier stays on the server, and its S256 challenge goes in the sign-in URL. */
export function pkce(): { verifier: string; challenge: string } {
	const verifier = randomBytes(32).toString('base64url');
	return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** Google's sign-in page for a desktop app, which redirects back to `redirectUri` on this Mac. */
export function signInUrl(g: Google, o: { clientId: string; redirectUri: string; challenge: string; state: string }): string {
	const query = new URLSearchParams({
		client_id: o.clientId,
		redirect_uri: o.redirectUri,
		response_type: 'code',
		scope: SCOPES.join(' '),
		code_challenge: o.challenge,
		code_challenge_method: 'S256',
		state: o.state,
		access_type: 'offline',
		prompt: 'consent'
	});
	return `${g.auth}?${query}`;
}

export type AccessToken = { token: string; expiresAt: number };

async function tokenRequest(g: Google, form: Record<string, string>): Promise<Record<string, unknown>> {
	const res = await fetch(g.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form) });
	const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
	if (res.ok) return body;
	const code = String(body.error ?? '');
	if (code === 'invalid_grant') throw new GoogleError('The YouTube sign-in expired or was revoked. Connect again in Settings.', 'expired');
	if (code === 'invalid_client' || code === 'unauthorized_client') throw new GoogleError('Google refuses this client ID and secret. Check them in Settings.', 'client');
	throw new GoogleError(`Google sign-in failed: ${String(body.error_description ?? (code || `HTTP ${res.status}`))}`);
}

const accessFrom = (body: Record<string, unknown>, now: number): AccessToken => ({
	token: String(body.access_token),
	expiresAt: now + Number(body.expires_in ?? 3600) * 1000
});

/** Trades the code from the sign-in redirect, with its PKCE verifier, for an access token and a refresh token. */
export async function exchangeCode(g: Google, client: YouTubeClient, o: { code: string; verifier: string; redirectUri: string }): Promise<{ access: AccessToken; refreshToken: string }> {
	const now = Date.now();
	const body = await tokenRequest(g, {
		client_id: client.clientId,
		client_secret: client.clientSecret,
		code: o.code,
		code_verifier: o.verifier,
		grant_type: 'authorization_code',
		redirect_uri: o.redirectUri
	});
	if (typeof body.refresh_token !== 'string') throw new GoogleError('Google sent no refresh token. Remove clipper at myaccount.google.com/permissions, then connect again.');
	return { access: accessFrom(body, now), refreshToken: body.refresh_token };
}

/** A new access token from the refresh token. */
export async function refreshAccess(g: Google, client: YouTubeClient, refreshToken: string): Promise<AccessToken> {
	const now = Date.now();
	const body = await tokenRequest(g, { client_id: client.clientId, client_secret: client.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' });
	return accessFrom(body, now);
}

/** Revokes a token and every token granted with it. True when Google confirms. */
export async function revokeToken(g: Google, token: string): Promise<boolean> {
	const res = await fetch(g.revoke, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) }).catch(() => null);
	return res?.ok ?? false;
}

async function apiError(res: Response): Promise<GoogleError> {
	const body = (await res.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
	const reason = body?.error?.errors?.[0]?.reason ?? '';
	if (reason === 'quotaExceeded') return new GoogleError('The Google Cloud project’s daily YouTube quota is used up. It resets at midnight Pacific time.');
	if (reason === 'uploadLimitExceeded') return new GoogleError('This channel has reached YouTube’s upload limit for now. Try again later.');
	if (reason === 'youtubeSignupRequired') return new GoogleError('This Google account has no YouTube channel. Make one on youtube.com, then connect again.');
	return new GoogleError(`YouTube said: ${body?.error?.message ?? `HTTP ${res.status}`}`);
}

/** The title of the channel the token uploads to. */
export async function channelTitle(g: Google, token: string): Promise<string> {
	const res = await fetch(`${g.api}/channels?part=snippet&mine=true`, { headers: { authorization: `Bearer ${token}` } });
	if (!res.ok) throw await apiError(res);
	const title = ((await res.json()) as { items?: { snippet?: { title?: unknown } }[] }).items?.[0]?.snippet?.title;
	if (typeof title !== 'string') throw new GoogleError('This Google account has no YouTube channel. Make one on youtube.com, then connect again.');
	return title;
}

/** A bearer token for the next request. `fresh` asks for a new one after YouTube answered 401. */
export type Auth = (fresh: boolean) => Promise<string>;

/** What YouTube made: the video's id and the privacy it set, which can differ from what was asked. */
export type Uploaded = { id: string; privacy: string };

/** 8 MiB. Google wants every chunk but the last in multiples of 256 KiB. */
export const CHUNK_BYTES = 8 * 1024 * 1024;
const RETRIES = 6;
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

/** What one answer from the upload session means for the next request. */
type Step = { done: Uploaded } | { at: number } | { retry: true } | { reauth: true } | { restart: true } | { fail: GoogleError };

async function stepOf(res: Response | null): Promise<Step> {
	if (!res) return { retry: true };
	if (res.status === 200 || res.status === 201) {
		const video = (await res.json()) as { id: string; status?: { privacyStatus?: string } };
		return { done: { id: video.id, privacy: video.status?.privacyStatus ?? '' } };
	}
	if (res.status === 308) return { at: nextByte(res.headers.get('range')) };
	if (res.status === 401) return { reauth: true };
	if (res.status === 404 || res.status === 410) return { restart: true };
	if (res.status >= 500 || res.status === 429) return { retry: true };
	return { fail: await apiError(res) };
}

/**
 * Uploads a video with YouTube's resumable protocol. It starts a session with the metadata, then
 * sends the file in chunks. After a network error, a 5xx, or a 401 (with a fresh token), it asks
 * the session how much arrived and goes on from there, backing off between tries. A session that
 * expired (404) starts again from the first byte, once. `onProgress` gets the fraction YouTube has.
 */
export async function uploadVideo(
	g: Google,
	auth: Auth,
	o: { path: string; size: number; meta: VideoMeta; signal: AbortSignal; onProgress: (fraction: number) => void; chunkBytes?: number; backoffMs?: number }
): Promise<Uploaded> {
	const chunkBytes = o.chunkBytes ?? CHUNK_BYTES;
	const backoffMs = o.backoffMs ?? 1000;
	let token = await auth(false);
	let refreshed = false;
	let failures = 0;
	let restarted = false;

	const request = (url: string, init: RequestInit) =>
		fetch(url, { ...init, signal: AbortSignal.any([o.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) }).catch((e) => {
			if (o.signal.aborted) throw e;
			return null;
		});

	/** Waits out a failed request, or gets a fresh token after a 401. Throws when the upload should give up. */
	async function recover(step: Step): Promise<void> {
		if ('reauth' in step) {
			if (refreshed) throw new GoogleError('YouTube refused the sign-in. Connect again in Settings.', 'expired');
			token = await auth(true);
			refreshed = true;
			return;
		}
		if (++failures > RETRIES) throw new GoogleError('The upload kept failing. Check the internet connection and try again.');
		await sleep(backoffMs * 2 ** (failures - 1), undefined, { signal: o.signal });
	}

	async function startSession(): Promise<string> {
		for (;;) {
			const res = await request(`${g.upload}/videos?uploadType=resumable&part=snippet,status`, {
				method: 'POST',
				headers: {
					authorization: `Bearer ${token}`,
					'content-type': 'application/json; charset=UTF-8',
					'x-upload-content-length': String(o.size),
					'x-upload-content-type': 'video/mp4'
				},
				body: JSON.stringify(videoResource(o.meta))
			});
			const location = res?.ok ? res.headers.get('location') : null;
			if (location) return location;
			const step = res?.ok ? { fail: new GoogleError('YouTube didn’t start the upload.') } : await stepOf(res);
			if ('fail' in step) throw step.fail;
			await recover(step);
		}
	}

	const file = await open(o.path);
	try {
		let session = await startSession();
		let at = 0;
		let ask = false;
		for (;;) {
			let res: Response | null;
			if (ask) {
				res = await request(session, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-range': `bytes */${o.size}` }, body: new Uint8Array(0) });
			} else {
				const end = Math.min(at + chunkBytes, o.size);
				const chunk = Buffer.alloc(end - at);
				await file.read(chunk, 0, chunk.length, at);
				res = await request(session, {
					method: 'PUT',
					headers: { authorization: `Bearer ${token}`, 'content-type': 'video/mp4', 'content-range': `bytes ${at}-${end - 1}/${o.size}` },
					body: chunk
				});
			}
			const step = await stepOf(res);
			if ('done' in step) {
				o.onProgress(1);
				return step.done;
			}
			if ('fail' in step) throw step.fail;
			if ('at' in step) {
				at = step.at;
				ask = false;
				failures = 0;
				refreshed = false;
				o.onProgress(at / o.size);
				continue;
			}
			if ('restart' in step) {
				if (restarted) throw new GoogleError('YouTube lost the upload twice. Try again.');
				restarted = true;
				session = await startSession();
				at = 0;
				ask = false;
				continue;
			}
			await recover(step);
			ask = true;
		}
	} finally {
		await file.close();
	}
}
