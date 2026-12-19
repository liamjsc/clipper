import { formatClock } from './timecode.ts';
import { xOfTime, type Segment } from './timeline.ts';

/** A labelled mark on the Highlights strip's ruler, `x` px from the strip's start. */
export type Tick = { x: number; label: string };

/** Ruler intervals in seconds, finest first: the editor ruler's steps. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

/** The least room between two ticks, so their labels never touch. */
const GAP = 72;

/** The finest interval, in seconds, at which ticks stand at least 72 px apart where `seconds` take `pixels`. */
export function rulerStep(seconds: number, pixels: number): number {
	return STEPS.find((s) => (s / seconds) * pixels >= GAP) ?? STEPS[STEPS.length - 1];
}

/**
 * The strip's ruler: a tick every `rulerStep` seconds from 0 to before the end, each where the strip
 * draws that moment. A short line is drawn wider than its length (`stripSegments`), so the interval
 * is chosen where the strip packs the most seconds into a pixel, and ticks spread out over the
 * widened lines.
 */
export function rulerTicks(segments: readonly Segment[]): Tick[] {
	const timed = segments.filter((s) => s.len > 0 && s.w > 0);
	if (timed.length === 0) return [];
	const densest = timed.reduce((a, b) => (b.w / b.len < a.w / a.len ? b : a));
	const step = rulerStep(densest.len, densest.w);
	const last = segments[segments.length - 1];
	const ticks: Tick[] = [];
	for (let s = 0; s < last.t + last.len; s += step) ticks.push({ x: xOfTime(segments, s), label: formatClock(s) });
	return ticks;
}
