import { error, json } from '@sveltejs/kit';
import { parseReelSpec } from '$lib/reels';
import { previewReel } from '$lib/server/reels';
import type { RequestHandler } from './$types';

/**
 * The clips a reel would take, with padded spans and the total length.
 * `?filter=<json>&pad_before=&pad_after=&order=&title_card=0|1`; anything left out takes the default.
 */
export const GET: RequestHandler = async ({ url }) => {
	const q = url.searchParams;
	let filter: unknown;
	try {
		filter = JSON.parse(q.get('filter') || '{}');
	} catch {
		error(400, 'filter is not JSON');
	}
	const spec = parseReelSpec({
		filter,
		padBeforeS: q.get('pad_before') ?? undefined,
		padAfterS: q.get('pad_after') ?? undefined,
		order: q.get('order') ?? undefined,
		titleCard: q.has('title_card') ? q.get('title_card') : undefined
	});
	if ('error' in spec) error(400, spec.error);
	return json(await previewReel(spec));
};
