import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { parseRange } from '$lib/range';
import { db, reels, sources, type Source } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

const source = (pick: (s: Source) => string | null) => (id: number) => {
	const s = db().select().from(sources).where(eq(sources.id, id)).get();
	return s ? pick(s) : null;
};

/** The file each kind streams, by the id in the URL: a source's proxy, sprite, or original, or a reel. */
const FILES: Partial<Record<string, (id: number) => string | null>> = {
	proxy: source((s) => s.proxyPath),
	thumbs: source((s) => s.thumbsPath),
	raw: source((s) => s.path),
	reel: (id) => db().select({ path: reels.path }).from(reels).where(eq(reels.id, id)).get()?.path ?? null
};

const TYPES: Record<string, string> = {
	'.mp4': 'video/mp4',
	'.mov': 'video/quicktime',
	'.jpg': 'image/jpeg'
};

export const GET: RequestHandler = async ({ params, request }) => {
	const path = FILES[params.kind]?.(Number(params.id)) ?? null;
	if (!path) error(404, 'Not found');
	const info = await stat(path).catch(() => null);
	if (!info) error(404, 'File missing');

	const headers = new Headers({
		'Accept-Ranges': 'bytes',
		'Content-Type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
		'Last-Modified': info.mtime.toUTCString(),
		'Cache-Control': 'no-cache'
	});
	const range = parseRange(request.headers.get('range'), info.size);
	if (range === 'invalid') {
		headers.set('Content-Range', `bytes */${info.size}`);
		return new Response(null, { status: 416, headers });
	}
	const { start, end } = range ?? { start: 0, end: info.size - 1 };
	headers.set('Content-Length', String(end - start + 1));
	if (range) headers.set('Content-Range', `bytes ${start}-${end}/${info.size}`);
	const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream;
	return new Response(body, { status: range ? 206 : 200, headers });
};
