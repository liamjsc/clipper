import { tagLabel } from './tags.ts';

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

/** Each clip's number within its own video, in time order. `clips` is in session order (`sortClips`). */
export function clipNumbers(clips: readonly { id: number; sourceId: number }[]): Map<number, number> {
	const counted = new Map<number, number>();
	return new Map(
		clips.map((c) => {
			const n = (counted.get(c.sourceId) ?? 0) + 1;
			counted.set(c.sourceId, n);
			return [c.id, n];
		})
	);
}

/** A tag as a clip's name reads it. */
export type NameTag = { actionLabel: string; playerId: number | null; playerName: string | null };

/** What titles and chips call each player, by id (`playerNames`). */
export type PlayerNames = ReadonlyMap<number, string>;

/** "Dan Thompson" is "Dan T". A one-word name stays as it is. */
function initialed(name: string): string {
	const next = name.trim().split(/\s+/)[1];
	return next ? `${firstName(name)} ${next[0].toUpperCase()}` : firstName(name);
}

/**
 * What titles and chips call each player in `tags`: the first name, or with the next word's
 * initial ("Dan T") when another player there has the same first name, or the whole name when
 * that still doesn't tell them apart. Pass a session's tags so a name means one player per session.
 */
export function playerNames(tags: readonly NameTag[]): Map<number, string> {
	const full = new Map<number, string>();
	for (const t of tags) if (t.playerId !== null && t.playerName !== null) full.set(t.playerId, t.playerName.trim());
	const names = new Map<number, string>();
	let left = [...full.keys()];
	for (const form of [firstName, initialed]) {
		const counts = new Map<string, number>();
		for (const id of left) {
			const key = form(full.get(id)!).toLowerCase();
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		left = left.filter((id) => {
			const label = form(full.get(id)!);
			if (counts.get(label.toLowerCase()) !== 1) return true;
			names.set(id, label);
			return false;
		});
	}
	for (const id of left) names.set(id, full.get(id)!);
	return names;
}

const isAction = (t: NameTag, label: string) => t.actionLabel.toLowerCase() === label;

/**
 * The players in `tags`, in tag order and each once, joined with commas. A clip's assist and score
 * read passer → scorer, whichever was tagged first. Empty when no tag has a player.
 */
export function clipPlayers(tags: readonly NameTag[], names: PlayerNames = playerNames(tags)): string {
	const tagged = tags.filter((t): t is NameTag & { playerId: number; playerName: string } => t.playerId !== null && t.playerName !== null);
	const nameOf = (t: (typeof tagged)[number]) => names.get(t.playerId) ?? firstName(t.playerName);
	const passer = tagged.find((t) => isAction(t, 'assist'));
	const scorer = tagged.find((t) => isAction(t, 'score'));
	const paired = passer && scorer && passer.playerId !== scorer.playerId ? [passer, scorer] : [];
	const pair = paired.length ? `${nameOf(paired[0])} → ${nameOf(paired[1])}` : '';
	const seen = new Set(paired.map((t) => t.playerId));
	const parts: string[] = [];
	for (const t of tagged) {
		if (paired.includes(t)) {
			if (!parts.includes(pair)) parts.push(pair);
		} else if (!seen.has(t.playerId)) {
			seen.add(t.playerId);
			parts.push(nameOf(t));
		}
	}
	return parts.join(', ');
}

/** A clip's title: its players (`clipPlayers`), or "Clip <n>" when no tag has a player. `n` is its number in its video. */
export function clipTitle(tags: readonly NameTag[], n: number, names: PlayerNames = playerNames(tags)): string {
	return clipPlayers(tags, names) || `Clip ${n}`;
}

/** The clip's actions, each once, in tag order: "Assist, Score". */
export function clipActions(tags: readonly NameTag[]): string {
	return [...new Set(tags.map((t) => t.actionLabel))].join(', ');
}

/** The clip as one line of text: "Linh → John · Assist, Score", "Clip 4 · Score", or "Clip 4" with no tags. */
export function clipName(tags: readonly NameTag[], n: number, names: PlayerNames = playerNames(tags)): string {
	const actions = clipActions(tags);
	const title = clipTitle(tags, n, names);
	return actions ? `${title} · ${actions}` : title;
}

/** A tag's chip, with the player as titles call them: "Score · Liam", "Assist · Dan T", "Block". */
export function chipLabel(t: NameTag & { points?: number | null }, names: PlayerNames): string {
	const player = t.playerId === null ? null : (names.get(t.playerId) ?? t.playerName);
	return tagLabel({ actionLabel: t.actionLabel, points: t.points ?? null, playerName: player });
}

/** The first word of a player's name, capitalized: "dan thompson" is "Dan". */
export function firstName(name: string): string {
	const word = name.trim().split(/\s+/)[0] ?? '';
	return word.charAt(0).toUpperCase() + word.slice(1);
}
