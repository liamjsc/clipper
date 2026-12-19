import { error, json } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { link, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { library } from '$lib/server/library';
import { listSongLengths, songPath } from '$lib/server/music';
import type { RequestHandler } from './$types';

/** The songs in the library's music folder, each with its length in seconds (null when ffprobe can't read one). */
export const GET: RequestHandler = async () => json(await listSongLengths(library()));

/**
 * Copies one song into the library's music folder. The body is the file, and `?name=&size=` say what
 * it is. It streams to a hidden part file, which becomes the song only when every byte arrived. A
 * song already there with the same name and size counts as added. One with the same name and
 * another size is refused.
 */
export const POST: RequestHandler = async ({ request, url }) => {
	const name = url.searchParams.get('name') ?? '';
	const size = Number(url.searchParams.get('size'));
	const lib = library();
	const file = songPath(lib, name);
	if (!file) error(400, 'A song is an .mp3, .m4a, .wav, or .aac file.');
	if (!request.body) error(400, 'No file came with the request');
	const there = await stat(file).catch(() => null);
	if (there) {
		if (there.size !== size) error(409, `The music folder already has a different ${name}. Rename the file and add it again.`);
		await request.arrayBuffer();
		return json({ name, songs: await listSongLengths(lib) });
	}

	const part = join(lib.music, `.${name}.${randomUUID()}.part`);
	try {
		await pipeline(Readable.fromWeb(request.body as import('node:stream/web').ReadableStream), createWriteStream(part, { flags: 'wx' }));
		const got = (await stat(part)).size;
		if (got !== size) error(400, `Only ${got} of ${size} bytes arrived. Try again.`);
		await link(part, file).catch(() => error(409, `The music folder already has a ${name}.`));
	} catch (e) {
		await rm(part, { force: true });
		if ((e as { status?: number }).status) throw e;
		error(400, `The copy stopped: ${e instanceof Error ? e.message : String(e)}`);
	}
	await rm(part, { force: true });
	return json({ name, songs: await listSongLengths(lib) }, { status: 201 });
};
