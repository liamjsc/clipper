import { error, json } from '@sveltejs/kit';
import { readJson } from '$lib/server/body';
import { checkLibraryUploads } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/** Says which of the offered files would be copied, before any is sent. Body: `{ files: [{ name, size }] }`. */
export const POST: RequestHandler = async ({ request }) => {
	const body = await readJson(request);
	if (!Array.isArray(body.files)) error(400, 'Expected a list of files');
	const offered = body.files.map((f: { name?: unknown; size?: unknown }) => ({ name: String(f?.name ?? ''), size: Number(f?.size) }));
	return json(await checkLibraryUploads(offered));
};
