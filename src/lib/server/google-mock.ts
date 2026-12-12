import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for Google's OAuth and YouTube upload endpoints, at the paths `googleAt` expects. The
 * tests run clipper's OAuth and upload code against it, and `scripts/mock-google.mjs` serves it
 * for a dev server started with `CLIPPER_GOOGLE`. It checks what Google checks: the client, the
 * PKCE verifier, the redirect URI, bearer tokens, and each chunk's place in the upload.
 * `GET /mock/videos` lists what arrived, with each video's size and SHA-256.
 */
export type MockOptions = {
	clientId?: string;
	clientSecret?: string;
	channel?: string;
	/** The privacy every upload gets, as for an unverified project. Null keeps what was asked. */
	forcePrivacy?: string | null;
	/** Chunks (from 0) whose PUT keeps half its bytes and answers 503, once each. */
	dropChunks?: number[];
	/** Sign-in answers access_denied, as when the user presses Cancel. */
	deny?: boolean;
};

export type MockVideo = { id: string; meta: { snippet: Record<string, unknown>; status: Record<string, unknown> }; bytes: Buffer; privacy: string };

export type GoogleMock = {
	url: string;
	close: () => Promise<void>;
	videos: MockVideo[];
	/** Each request's method, path, and headers, so a test can check what clipper sent. */
	requests: { method: string; path: string; headers: IncomingMessage['headers'] }[];
	/** Live refresh tokens. Revoking one removes it. */
	refreshTokens: Set<string>;
	/** Makes every access token issued so far fail with 401. */
	expireAccessTokens: () => void;
};

type Session = { meta: MockVideo['meta']; size: number; chunks: Buffer[]; received: number; puts: number; video?: MockVideo };

const token = () => randomBytes(18).toString('base64url');

function read(req: IncomingMessage): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const parts: Buffer[] = [];
		req.on('data', (c: Buffer) => parts.push(c));
		req.on('end', () => resolve(Buffer.concat(parts)));
		req.on('error', reject);
	});
}

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
	const text = body === undefined ? '' : JSON.stringify(body);
	res.writeHead(status, { ...(text && { 'content-type': 'application/json' }), ...headers });
	res.end(text);
}

const apiError = (code: number, reason: string, message: string) => ({ error: { code, message, errors: [{ reason, message }] } });

export async function startGoogleMock(o: MockOptions = {}, port = 0): Promise<GoogleMock> {
	const clientId = o.clientId ?? 'mock-client.apps.googleusercontent.com';
	const clientSecret = o.clientSecret ?? 'mock-secret';
	const codes = new Map<string, { challenge: string; redirectUri: string }>();
	const refreshTokens = new Set<string>();
	const accessTokens = new Set<string>();
	const sessions = new Map<string, Session>();
	const dropped = new Set<number>();
	const videos: MockVideo[] = [];
	const requests: GoogleMock['requests'] = [];
	let url = '';

	const bearer = (req: IncomingMessage) => accessTokens.has((req.headers.authorization ?? '').replace(/^Bearer /, ''));
	const issueAccess = () => {
		const access = token();
		accessTokens.add(access);
		return { access_token: access, expires_in: 3599, token_type: 'Bearer' };
	};

	async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
		const u = new URL(req.url ?? '/', url);
		requests.push({ method: req.method ?? '', path: u.pathname, headers: req.headers });
		const body = await read(req);

		if (req.method === 'GET' && u.pathname === '/o/oauth2/v2/auth') {
			const q = u.searchParams;
			if (q.get('client_id') !== clientId) return send(res, 400, { error: 'invalid_client' });
			if (q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) return send(res, 400, { error: 'invalid_request' });
			const back = new URL(q.get('redirect_uri') ?? '');
			back.searchParams.set('state', q.get('state') ?? '');
			if (o.deny) back.searchParams.set('error', 'access_denied');
			else {
				const code = token();
				codes.set(code, { challenge: q.get('code_challenge')!, redirectUri: q.get('redirect_uri')! });
				back.searchParams.set('code', code);
			}
			res.writeHead(302, { location: back.toString() });
			return void res.end();
		}

		if (req.method === 'POST' && u.pathname === '/token') {
			const f = new URLSearchParams(body.toString());
			if (f.get('client_id') !== clientId || f.get('client_secret') !== clientSecret) return send(res, 401, { error: 'invalid_client' });
			if (f.get('grant_type') === 'authorization_code') {
				const grant = codes.get(f.get('code') ?? '');
				const challenge = createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url');
				if (!grant || grant.redirectUri !== f.get('redirect_uri') || grant.challenge !== challenge) return send(res, 400, { error: 'invalid_grant' });
				codes.delete(f.get('code')!);
				const refresh = token();
				refreshTokens.add(refresh);
				return send(res, 200, { ...issueAccess(), refresh_token: refresh, scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly' });
			}
			if (f.get('grant_type') === 'refresh_token') {
				if (!refreshTokens.has(f.get('refresh_token') ?? '')) return send(res, 400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
				return send(res, 200, issueAccess());
			}
			return send(res, 400, { error: 'unsupported_grant_type' });
		}

		if (req.method === 'POST' && u.pathname === '/revoke') {
			const t = new URLSearchParams(body.toString()).get('token') ?? '';
			const known = refreshTokens.delete(t) || accessTokens.delete(t);
			return send(res, known ? 200 : 400, known ? {} : { error: 'invalid_token' });
		}

		if (req.method === 'GET' && u.pathname === '/youtube/v3/channels') {
			if (!bearer(req)) return send(res, 401, apiError(401, 'authError', 'Invalid Credentials'));
			return send(res, 200, { items: [{ id: 'UCmock', snippet: { title: o.channel ?? 'Mock Channel' } }] });
		}

		if (req.method === 'POST' && u.pathname === '/upload/youtube/v3/videos') {
			if (!bearer(req)) return send(res, 401, apiError(401, 'authError', 'Invalid Credentials'));
			if (u.searchParams.get('uploadType') !== 'resumable') return send(res, 400, apiError(400, 'badRequest', 'Expected uploadType=resumable'));
			const size = Number(req.headers['x-upload-content-length']);
			if (!Number.isInteger(size) || size <= 0) return send(res, 400, apiError(400, 'badRequest', 'Missing X-Upload-Content-Length'));
			const id = token();
			sessions.set(id, { meta: JSON.parse(body.toString()), size, chunks: [], received: 0, puts: 0 });
			return send(res, 200, undefined, { location: `${url}/upload/session/${id}` });
		}

		const session = u.pathname.match(/^\/upload\/session\/([\w-]+)$/);
		if (req.method === 'PUT' && session) {
			if (!bearer(req)) return send(res, 401, apiError(401, 'authError', 'Invalid Credentials'));
			const s = sessions.get(session[1]);
			if (!s) return send(res, 404, apiError(404, 'notFound', 'Upload session not found'));
			const range = String(req.headers['content-range'] ?? '');
			const answer = () => {
				if (s.received < s.size) return send(res, 308, undefined, s.received > 0 ? { range: `bytes=0-${s.received - 1}` } : {});
				if (!s.video) {
					s.video = { id: token().slice(0, 11), meta: s.meta, bytes: Buffer.concat(s.chunks), privacy: o.forcePrivacy ?? String(s.meta.status.privacyStatus) };
					videos.push(s.video);
				}
				const { id, privacy } = s.video;
				return send(res, 201, { kind: 'youtube#video', id, snippet: s.meta.snippet, status: { ...s.meta.status, privacyStatus: privacy, uploadStatus: 'uploaded' } });
			};
			if (range === `bytes */${s.size}`) return answer();
			const m = range.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
			if (!m || Number(m[3]) !== s.size || Number(m[1]) !== s.received || Number(m[2]) - Number(m[1]) + 1 !== body.length) {
				return send(res, 400, apiError(400, 'badContentRange', `Bad Content-Range ${range} with ${body.length} bytes at ${s.received}`));
			}
			const n = s.puts++;
			if (o.dropChunks?.includes(n) && !dropped.has(n)) {
				dropped.add(n);
				const half = body.subarray(0, Math.floor(body.length / 2));
				s.chunks.push(half);
				s.received += half.length;
				return send(res, 503, apiError(503, 'backendError', 'Backend Error'));
			}
			s.chunks.push(body);
			s.received += body.length;
			return answer();
		}

		if (req.method === 'GET' && u.pathname === '/mock/videos') {
			return send(res, 200, videos.map((v) => ({ id: v.id, size: v.bytes.length, sha256: createHash('sha256').update(v.bytes).digest('hex'), privacy: v.privacy, meta: v.meta })));
		}

		send(res, 404, { error: 'not_found' });
	}

	const server = createServer((req, res) => {
		handle(req, res).catch((e) => send(res, 500, { error: String(e) }));
	});
	await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	return {
		url,
		close: () => new Promise((resolve) => server.close(() => resolve())),
		videos,
		requests,
		refreshTokens,
		expireAccessTokens: () => accessTokens.clear()
	};
}
