import { asc, eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { YOUTUBE_PRIVACY, type YouTubePrivacy } from '../domain.ts';
import { sessionName } from '../sessions.ts';
import type { YouTubeClient } from '../settings.ts';
import { uploadDescription, youtubeState, type VideoMeta, type YouTubeState } from '../youtube.ts';
import { clips, clipTags, db, players, reelClips, reels, sessions } from './db/index.ts';
import {
	channelTitle,
	exchangeCode,
	GOOGLE,
	googleAt,
	GoogleError,
	pkce,
	refreshAccess,
	revokeToken,
	signInUrl,
	uploadVideo,
	type AccessToken,
	type Uploaded
} from './google.ts';
import type { Library } from './library.ts';
import { readSettings, saveSettings, SETTINGS_FILE } from './settings.ts';

/** Google's endpoints, or the mock's when `CLIPPER_GOOGLE` names its base URL. */
const google = () => (process.env.CLIPPER_GOOGLE ? googleAt(process.env.CLIPPER_GOOGLE) : GOOGLE);

/** How long a sign-in can take between Connect and Google's redirect back. */
const SIGN_IN_MS = 10 * 60 * 1000;

type Cache = {
	/** Sign-ins in progress: the PKCE verifier and redirect URI under each sign-in's random state. */
	pending: Map<string, { verifier: string; redirectUri: string; at: number }>;
	/** The access token in use, and the refresh token it came from. */
	access: (AccessToken & { refreshToken: string }) | null;
};
const cache = globalThis as { clipperYouTube?: Cache };
const state: Cache = (cache.clipperYouTube ??= { pending: new Map(), access: null });

export function connection(): YouTubeState {
	return youtubeState(SETTINGS_FILE, readSettings());
}

/** Saves a client ID and secret. Tokens from another client don't work with them, so any are dropped. */
export function saveClient(client: YouTubeClient): void {
	state.access = null;
	saveSettings({ youtube: { clientId: client.clientId, clientSecret: client.clientSecret } });
}

/** Disconnects, then forgets the client too. */
export async function forgetClient(): Promise<boolean> {
	const revoked = await disconnect();
	saveSettings({ youtube: undefined });
	return revoked;
}

/** Starts a sign-in: keeps a PKCE verifier under a random state and returns Google's sign-in URL. */
export function startConnect(redirectUri: string): string {
	const client = readSettings().youtube;
	if (!client) throw new GoogleError('Save a client ID and secret first.');
	const now = Date.now();
	for (const [key, p] of state.pending) if (now - p.at > SIGN_IN_MS) state.pending.delete(key);
	const { verifier, challenge } = pkce();
	const key = randomBytes(16).toString('base64url');
	state.pending.set(key, { verifier, redirectUri, at: now });
	return signInUrl(google(), { clientId: client.clientId, redirectUri, challenge, state: key });
}

/** Finishes a sign-in from Google's redirect: trades the code, reads the channel, saves both, and returns the channel's title. */
export async function finishConnect(query: URLSearchParams): Promise<string> {
	const key = query.get('state') ?? '';
	const pending = state.pending.get(key);
	state.pending.delete(key);
	if (!pending || Date.now() - pending.at > SIGN_IN_MS) throw new GoogleError('That sign-in is out of date. Press Connect again.');
	const denied = query.get('error');
	if (denied) throw new GoogleError(denied === 'access_denied' ? 'The sign-in was cancelled.' : `Google sign-in failed: ${denied}`);
	const client = readSettings().youtube;
	if (!client) throw new GoogleError('Save a client ID and secret first.');
	const { access, refreshToken } = await exchangeCode(google(), client, { code: query.get('code') ?? '', verifier: pending.verifier, redirectUri: pending.redirectUri });
	const channel = await channelTitle(google(), access.token);
	saveSettings({ youtube: { clientId: client.clientId, clientSecret: client.clientSecret, refreshToken, channelTitle: channel } });
	state.access = { ...access, refreshToken };
	return channel;
}

/** Revokes the refresh token at Google and forgets it, keeping the client. True when Google confirmed the revoke. */
export async function disconnect(): Promise<boolean> {
	const y = readSettings().youtube;
	state.access = null;
	if (!y?.refreshToken) return true;
	const revoked = await revokeToken(google(), y.refreshToken);
	saveSettings({ youtube: { clientId: y.clientId, clientSecret: y.clientSecret } });
	return revoked;
}

/**
 * An access token, refreshed when it has under a minute left or `fresh` asks. A refresh token that
 * Google no longer takes is forgotten, so Settings offers Connect again.
 */
async function accessToken(fresh: boolean): Promise<string> {
	const y = readSettings().youtube;
	if (!y?.refreshToken) throw new GoogleError('Connect YouTube in Settings first.', 'expired');
	const a = state.access;
	if (!fresh && a?.refreshToken === y.refreshToken && a.expiresAt - 60_000 > Date.now()) return a.token;
	try {
		const next = await refreshAccess(google(), y, y.refreshToken);
		state.access = { ...next, refreshToken: y.refreshToken };
		return next.token;
	} catch (e) {
		if (e instanceof GoogleError && e.kind === 'expired') saveSettings({ youtube: { clientId: y.clientId, clientSecret: y.clientSecret } });
		throw e;
	}
}

/** Uploads a reel's file to YouTube, then records the video's id, the privacy YouTube set, and when. */
export async function uploadReel(lib: Library, reelId: number, meta: VideoMeta, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<Uploaded> {
	const reel = lib.db.select().from(reels).where(eq(reels.id, reelId)).get();
	if (!reel?.path || reel.status !== 'ready') throw new GoogleError('The highlight has no rendered video to upload.');
	const { size } = await stat(reel.path);
	const video = await uploadVideo(google(), accessToken, { path: reel.path, size, meta, signal, onProgress });
	const privacy = YOUTUBE_PRIVACY.includes(video.privacy as YouTubePrivacy) ? (video.privacy as YouTubePrivacy) : meta.privacy;
	lib.db.update(reels).set({ youtubeId: video.id, youtubePrivacy: privacy, youtubeUploadedAt: new Date().toISOString() }).where(eq(reels.id, reelId)).run();
	console.log(`clipper youtube: reel ${reelId} is video ${video.id}, ${privacy} (asked ${meta.privacy})`);
	return video;
}

/** What the Upload dialog starts with: the reel's name, a description of its sessions and players, and the privacy it last had. */
export function uploadDefaults(reelId: number): VideoMeta | null {
	const reel = db().select().from(reels).where(eq(reels.id, reelId)).get();
	if (!reel) return null;
	const inReel = db()
		.select({ date: sessions.date, name: sessions.name })
		.from(reelClips)
		.innerJoin(clips, eq(clips.id, reelClips.clipId))
		.innerJoin(sessions, eq(sessions.id, clips.sessionId))
		.where(eq(reelClips.reelId, reelId))
		.orderBy(asc(sessions.date), asc(sessions.id))
		.all();
	const tagged = db()
		.selectDistinct({ name: players.name })
		.from(reelClips)
		.innerJoin(clipTags, eq(clipTags.clipId, reelClips.clipId))
		.innerJoin(players, eq(players.id, clipTags.playerId))
		.where(eq(reelClips.reelId, reelId))
		.all();
	return {
		title: reel.name.slice(0, 100),
		description: uploadDescription({ sessions: inReel.map(sessionName), players: tagged.map((p) => p.name) }),
		privacy: reel.youtubePrivacy
	};
}
