export type SourceLike = {
	id: number;
	chapterGroup: string;
	chapterIndex: number;
	recordedAt: string;
	durationS: number;
};

export type ChapterGroup<S extends SourceLike> = { key: string; chapters: S[]; durationS: number };

/** A session's sources as recordings in time order, each with its chapters in order. */
export function chapterGroups<S extends SourceLike>(sources: readonly S[]): ChapterGroup<S>[] {
	const byKey = new Map<string, S[]>();
	for (const s of sources) {
		const list = byKey.get(s.chapterGroup) ?? [];
		list.push(s);
		byKey.set(s.chapterGroup, list);
	}
	const groups = [...byKey].map(([key, chapters]) => {
		chapters.sort((a, b) => a.chapterIndex - b.chapterIndex);
		return { key, chapters, durationS: chapters.reduce((t, c) => t + c.durationS, 0) };
	});
	const start = (g: ChapterGroup<S>) => g.chapters.reduce((m, c) => (c.recordedAt < m ? c.recordedAt : m), g.chapters[0].recordedAt);
	return groups.sort((a, b) => start(a).localeCompare(start(b)) || a.key.localeCompare(b.key));
}

export function orderSources<S extends SourceLike>(sources: readonly S[]): S[] {
	return chapterGroups(sources).flatMap((g) => g.chapters);
}

/**
 * Seconds from the start of the session to the start of each source. A recording starts at its
 * earliest chapter's timestamp and its chapters follow back to back.
 */
export function sourceOffsets(sources: readonly SourceLike[]): Map<number, number> {
	const groups = chapterGroups(sources);
	const offsets = new Map<number, number>();
	if (groups.length === 0) return offsets;
	const sessionStart = Date.parse(groups[0].chapters[0].recordedAt);
	for (const g of groups) {
		let t = Math.max(0, (Date.parse(g.chapters[0].recordedAt) - sessionStart) / 1000);
		for (const c of g.chapters) {
			offsets.set(c.id, t);
			t += c.durationS;
		}
	}
	return offsets;
}
