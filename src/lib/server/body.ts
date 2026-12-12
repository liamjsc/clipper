import { error } from '@sveltejs/kit';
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

export function optionalId(value: unknown): number | null {
	if (value === null || value === undefined || value === '') return null;
	const n = Number(value);
	if (!Number.isInteger(n) || n <= 0) error(400, 'Bad id');
	return n;
}
