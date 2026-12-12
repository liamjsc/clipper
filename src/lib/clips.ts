export type Span = { id: number; sourceId: number; inS: number; outS: number };

export function overlaps(a: Span, b: Span): boolean {
	return a.sourceId === b.sourceId && a.inS < b.outS && b.inS < a.outS;
}

/** Session order: by source position (see orderSources), then in point, then creation. */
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

export type NameTag = { clipId: number; actionId: number; actionLabel: string; playerId: number | null; playerName: string | null };

/**
 * "Clip 3" until the clip has a tag, then its tags joined with " + ": "Linh Move 1 + Brian
 * Score 3". The number counts that player's tags of that action in the session, in clip order. A
 * tag with no player is the action alone. `n` is the clip's number in the session's list.
 */
export function clipName(clip: { id: number; n: number }, tagsInSessionOrder: readonly NameTag[]): string {
	const counts = new Map<string, number>();
	const parts: string[] = [];
	for (const t of tagsInSessionOrder) {
		if (t.playerId === null || t.playerName === null) {
			if (t.clipId === clip.id) parts.push(t.actionLabel);
			continue;
		}
		const key = `${t.playerId} ${t.actionId}`;
		const count = (counts.get(key) ?? 0) + 1;
		counts.set(key, count);
		if (t.clipId === clip.id) parts.push(`${firstName(t.playerName)} ${t.actionLabel} ${count}`);
	}
	return parts.length ? parts.join(' + ') : `Clip ${clip.n}`;
}

/** The first word of a player's name, capitalized: "dan thompson" is "Dan". */
export function firstName(name: string): string {
	const word = name.trim().split(/\s+/)[0] ?? '';
	return word.charAt(0).toUpperCase() + word.slice(1);
}
