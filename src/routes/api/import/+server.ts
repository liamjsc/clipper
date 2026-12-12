import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { link, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { db, sessions } from '$lib/server/db/index';
import { importCopied, type ImportTarget } from '$lib/server/importer';
import { library } from '$lib/server/library';
import { checkLibraryUploads } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

function parseTarget(value: string | null): ImportTarget {
	if (!value) return null;
	if (value === 'new') return 'new';
	const id = Number(value);
	if (!Number.isInteger(id) || !db().select({ id: sessions.id }).from(sessions).where(eq(sessions.id, id)).get()) error(404, 'No such session');
	return id;
}

const message = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0] : String(e));

/**
 * Copies one video into the library's `raw/` and imports it. The body is the file itself, and
 * `?name=&size=&session=` say what it is and where it goes. It streams to a hidden part file, which
 * becomes the real file only when every byte arrived, and never replaces a file already there.
 */
export const POST: RequestHandler = async ({ request, url }) => {
	const name = url.searchParams.get('name') ?? '';
	const size = Number(url.searchParams.get('size'));
	const target = parseTarget(url.searchParams.get('session'));
	const check = await checkLibraryUploads([{ name, size }]);
	const { verdict } = check.files[0];
	if (verdict.kind !== 'ok') error(409, verdict.reason);
	if (check.problem) error(507, check.problem);
	if (!request.body) error(400, 'No file came with the request');

	const { raw } = library();
	const file = join(raw, name);
	const part = join(raw, `.${name}.${randomUUID()}.part`);
	try {
		await pipeline(Readable.fromWeb(request.body as import('node:stream/web').ReadableStream), createWriteStream(part, { flags: 'wx' }));
		const got = (await stat(part)).size;
		if (got !== size) error(400, `Only ${got} of ${size} bytes arrived. Try again.`);
		await link(part, file).catch(() => error(409, 'The raw folder already has a file with this name.'));
	} catch (e) {
		await rm(part, { force: true });
		if ((e as { status?: number }).status) throw e;
		error(400, `The copy stopped: ${message(e)}`);
	}
	await rm(part, { force: true });

	try {
		const placed = await importCopied(file, target);
		const session = db().select({ name: sessions.name }).from(sessions).where(eq(sessions.id, placed.sessionId)).get();
		return json({ ...placed, sessionName: session?.name ?? '' }, { status: 201 });
	} catch (e) {
		await rm(file, { force: true });
		error(400, `clipper couldn't read ${name}: ${message(e)}`);
	}
};
