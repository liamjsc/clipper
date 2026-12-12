export type Span = { id: number; sourceId: number; inS: number; outS: number };

export function overlaps(a: Span, b: Span): boolean {
	return a.sourceId === b.sourceId && a.inS < b.outS && b.inS < a.outS;
}

/** Game order: by source position (see orderSources), then in point, then creation. */
export function sortClips<C extends Span>(clips: readonly C[], sourceOrder: readonly number[]): C[] {
	const rank = new Map(sourceOrder.map((id, i) => [id, i]));
	const pos = (c: C) => rank.get(c.sourceId) ?? Number.MAX_SAFE_INTEGER;
	return [...clips].sort((a, b) => pos(a) - pos(b) || a.inS - b.inS || a.id - b.id);
}

/** Packs one source's clips into the fewest timeline lanes so overlapping bars never cover each other. */
export function assignLanes(clips: readonly Span[]): Map<number, number> {
	const lanes: number[] = [];
	const result = new Map<number, number>();
	for (const c of [...clips].sort((a, b) => a.inS - b.inS || a.id - b.id)) {
		let lane = lanes.findIndex((end) => end <= c.inS);
		if (lane === -1) lane = lanes.push(0) - 1;
		lanes[lane] = c.outS;
		result.set(c.id, lane);
	}
	return result;
}
