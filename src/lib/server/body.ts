import { error } from '@sveltejs/kit';
import { parseCrop, type Crop } from '../crop.ts';
import { round3 } from '../timecode.ts';

export async function readJson(request: Request): Promise<Record<string, unknown>> {
	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') error(400, 'Expected a JSON object');
	return body as Record<string, unknown>;
}

/** A clip span inside a source of `durationS` seconds, rounded to milliseconds. */
export function parseSpan(body: Record<string, unknown>, durationS: number): { inS: number; outS: number } {
	const inS = round3(Number(body.inS));
	const outS = round3(Number(body.outS));
	if (!Number.isFinite(inS) || !Number.isFinite(outS) || inS < 0 || outS <= inS || outS > durationS + 0.001) {
		error(400, 'In must come before out, inside the file');
	}
	return { inS, outS };
}

/** A clip's framing from a request: null, or a crop `parseCrop` reads, as a line's is. */
export function readCrop(value: unknown): Crop | null {
	const crop = parseCrop(value);
	if (crop && 'error' in crop) error(400, crop.error);
	return crop;
}

export function optionalId(value: unknown): number | null {
	if (value === null || value === undefined || value === '') return null;
	const n = Number(value);
	if (!Number.isInteger(n) || n <= 0) error(400, 'Bad id');
	return n;
}

export type TagInput = { id: number | null; actionId: number; points: number | null; playerId: number | null };

/** A tag to add. Undo restores a removed tag with its old id, points, and player. */
export function parseTag(body: Record<string, unknown>): TagInput {
	const actionId = optionalId(body.actionId);
	if (!actionId) error(400, 'A tag needs an action');
	const points = body.points ?? null;
	if (points !== null && points !== 2 && points !== 3) error(400, 'Points are 2 or 3');
	return { id: optionalId(body.id), actionId, points, playerId: optionalId(body.playerId) };
}
