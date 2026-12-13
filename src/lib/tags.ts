export type TagLike = { actionLabel: string; points: number | null; playerName: string | null };

/** `Score 3 · Liam`, `Assist · Ben`, `Block`. Points come only from tags made before round 2. */
export function tagLabel(t: TagLike): string {
	const head = t.points ? `${t.actionLabel} ${t.points}` : t.actionLabel;
	return t.playerName ? `${head} · ${t.playerName}` : head;
}

/** An action picked for a clip, waiting for its player. Nothing is written until it completes. */
export type Pending = { clipId: number; actionId: number };

/**
 * The editor's tag flow. `player` waits for a player key or click. `scorer` follows an assist that
 * got its passer: its pending Score tag waits for the scorer, and finishing it with no player
 * writes nothing. `naming` has the quick-add name field open, for the pending tag or, with no
 * pending tag, for a new player alone. `scorer` on it means it opened from the scorer step.
 */
export type TagStep =
	| { kind: 'idle' }
	| { kind: 'player'; pending: Pending }
	| { kind: 'scorer'; pending: Pending }
	| { kind: 'naming'; pending: Pending | null; scorer?: true };

/** The actions the assist-and-score flow chains: an assist with its passer asks for the scorer. */
export type ScoreFlow = { assist: number; score: number };

/** The Assist and Score actions, by label whatever the case, or null if either is gone. */
export function scoreFlow(actions: readonly { id: number; label: string }[]): ScoreFlow | null {
	const find = (label: string) => actions.find((a) => a.label.toLowerCase() === label)?.id;
	const assist = find('assist');
	const score = find('score');
	return assist === undefined || score === undefined ? null : { assist, score };
}

/**
 * `action` is an action key or click, `player` a player key or click (null finishes with no
 * player, as Esc does), `add` is +, and `back` closes the name field.
 */
export type TagInput =
	| { kind: 'action'; actionId: number }
	| { kind: 'player'; playerId: number | null }
	| { kind: 'add' }
	| { kind: 'back' };

export type TagWrite = Pending & { playerId: number | null };

/** The next step, and the tag to write first. If the write fails, the step stays where it was. */
export type TagResult = { next: TagStep; write: TagWrite | null };

export const IDLE: TagStep = { kind: 'idle' };

/**
 * Feeds one input to the tag flow. `target` is the selected clip, which a new action tags. With
 * `flow`, an assist that gets a player goes on to the scorer step (A, passer, scorer).
 */
export function tagInput(step: TagStep, input: TagInput, target: number | null, flow: ScoreFlow | null = null): TagResult {
	const pending = step.kind === 'idle' ? null : step.pending;
	const optional = step.kind === 'scorer' || (step.kind === 'naming' && step.scorer === true);
	switch (input.kind) {
		case 'action': {
			const clipId = pending?.clipId ?? target;
			if (clipId === null) return { next: step, write: null };
			return {
				next: { kind: 'player', pending: { clipId, actionId: input.actionId } },
				write: pending && !optional ? { ...pending, playerId: null } : null
			};
		}
		case 'player': {
			if (!pending || (optional && input.playerId === null)) return { next: IDLE, write: null };
			const write = { ...pending, playerId: input.playerId };
			const assisted = flow !== null && !optional && pending.actionId === flow.assist && input.playerId !== null;
			return { next: assisted ? { kind: 'scorer', pending: { clipId: pending.clipId, actionId: flow.score } } : IDLE, write };
		}
		case 'add':
			return { next: optional ? { kind: 'naming', pending, scorer: true } : { kind: 'naming', pending }, write: null };
		case 'back':
			if (step.kind !== 'naming') return { next: step, write: null };
			if (!pending) return { next: IDLE, write: null };
			return { next: { kind: step.scorer ? 'scorer' : 'player', pending }, write: null };
	}
}

/**
 * The players a typed name matches, best first: names that start with it (the first name, or the
 * whole name when it has a space), then names with a later word that starts with it (the last
 * name), then names that hold it anywhere. Within each group, players in `recentIds` (most recently
 * tagged first) come first, then the rest by name. An empty query matches everyone.
 */
export function rankPlayers<P extends { id: number; name: string }>(query: string, players: readonly P[], recentIds: readonly number[]): P[] {
	const typed = query.trim().toLowerCase();
	const recency = new Map(recentIds.map((id, i) => [id, i]));
	const rank = (id: number) => recency.get(id) ?? recentIds.length;
	const group = (name: string) => {
		const full = name.trim().toLowerCase();
		if (full.startsWith(typed)) return 0;
		if (full.split(/\s+/).slice(1).some((word) => word.startsWith(typed))) return 1;
		return full.includes(typed) ? 2 : null;
	};
	return players
		.map((player) => ({ player, group: group(player.name) }))
		.filter((m): m is { player: P; group: number } => m.group !== null)
		.sort((a, b) => a.group - b.group || rank(a.player.id) - rank(b.player.id) || a.player.name.localeCompare(b.player.name))
		.map((m) => m.player);
}
