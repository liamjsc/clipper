export type TagLike = { actionLabel: string; points: number | null; playerName: string | null };

/** `Score 3 · Liam`, `Assist · Ben`, `Block`. Points come only from tags made before round 2. */
export function tagLabel(t: TagLike): string {
	const head = t.points ? `${t.actionLabel} ${t.points}` : t.actionLabel;
	return t.playerName ? `${head} · ${t.playerName}` : head;
}

/** An action picked for a clip, waiting for its player. Nothing is written until it completes. */
export type Pending = { clipId: number; actionId: number };

/**
 * The editor's tag flow. `player` waits for a player: the name field is open under the action's
 * label. `scorer` follows an assist that got its passer: its pending Score tag waits for the scorer,
 * and finishing it with no player writes nothing.
 */
export type TagStep = { kind: 'idle' } | { kind: 'player'; pending: Pending } | { kind: 'scorer'; pending: Pending };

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
 * `action` is an action key or click, `player` a picked player (null is Enter on an empty field,
 * which tags with no player), and `cancel` is Esc.
 */
export type TagInput = { kind: 'action'; actionId: number } | { kind: 'player'; playerId: number | null } | { kind: 'cancel' };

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
	switch (input.kind) {
		case 'action': {
			const clipId = pending?.clipId ?? target;
			if (clipId === null) return { next: step, write: null };
			return { next: { kind: 'player', pending: { clipId, actionId: input.actionId } }, write: null };
		}
		case 'player': {
			if (!pending || (step.kind === 'scorer' && input.playerId === null)) return { next: IDLE, write: null };
			const write = { ...pending, playerId: input.playerId };
			const assisted = flow !== null && step.kind === 'player' && pending.actionId === flow.assist && input.playerId !== null;
			return { next: assisted ? { kind: 'scorer', pending: { clipId: pending.clipId, actionId: flow.score } } : IDLE, write };
		}
		case 'cancel':
			return { next: IDLE, write: null };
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
