/** In and out marks as frames. A clip covers [in, out): the out frame is the first one left out. */
export type Marks = { in: number | null; out: number | null };

export const NO_MARKS: Marks = { in: null, out: null };
export const PRE_ROLL_S = 8;

export function isRange(m: Marks): m is { in: number; out: number } {
	return m.in !== null && m.out !== null && m.out > m.in;
}

/** I keeps an existing out unless the new in lands on or after it. */
export function markIn(m: Marks, frame: number): Marks {
	return { in: frame, out: m.out !== null && m.out > frame ? m.out : null };
}

/** O with no in (or an in at or after it) puts the in PRE_ROLL_S earlier. */
export function markOut(m: Marks, frame: number, fps: number): Marks {
	if (frame <= 0) return m;
	if (m.in !== null && m.in < frame) return { in: m.in, out: frame };
	return { in: Math.max(0, frame - Math.round(PRE_ROLL_S * fps)), out: frame };
}

export type Nudged = { marks: Marks; moved: 'in' | 'out' | null };

/** Moves the mark nearest the playhead by `delta` frames, keeping in < out within the file. */
export function nudge(m: Marks, playhead: number, delta: number, frameCount: number): Nudged {
	const which =
		m.in === null && m.out === null
			? null
			: m.out === null || (m.in !== null && Math.abs(m.in - playhead) <= Math.abs(m.out - playhead))
				? 'in'
				: 'out';
	if (which === 'in' && m.in !== null) {
		const next = Math.max(0, Math.min(m.in + delta, m.out === null ? frameCount - 1 : m.out - 1));
		return { marks: { ...m, in: next }, moved: 'in' };
	}
	if (which === 'out' && m.out !== null) {
		const next = Math.min(frameCount, Math.max(m.out + delta, m.in === null ? 1 : m.in + 1));
		return { marks: { ...m, out: next }, moved: 'out' };
	}
	return { marks: m, moved: null };
}
