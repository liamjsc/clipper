export type TagLike = { actionLabel: string; points: number | null; playerName: string | null };

/** `Score 3 · Liam`, `Assist · Ben`, `Block`. Points come only from tags made before round 2. */
export function tagLabel(t: TagLike): string {
	const head = t.points ? `${t.actionLabel} ${t.points}` : t.actionLabel;
	return t.playerName ? `${head} · ${t.playerName}` : head;
}

/** An action picked for a clip, waiting for its player. Nothing is written until it completes. */
export type Pending = { clipId: number; actionId: number };

/**
 * The editor's tag flow. `player` waits for a player key or click. `naming` has the quick-add
 * name field open, for the pending tag or, with no pending tag, for a new player alone.
 */
export type TagStep = { kind: 'idle' } | { kind: 'player'; pending: Pending } | { kind: 'naming'; pending: Pending | null };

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

/** Feeds one input to the tag flow. `target` is the selected clip, which a new action tags. */
export function tagInput(step: TagStep, input: TagInput, target: number | null): TagResult {
	const pending = step.kind === 'idle' ? null : step.pending;
	switch (input.kind) {
		case 'action': {
			const clipId = pending?.clipId ?? target;
			if (clipId === null) return { next: step, write: null };
			return {
				next: { kind: 'player', pending: { clipId, actionId: input.actionId } },
				write: pending && { ...pending, playerId: null }
			};
		}
		case 'player':
			return { next: IDLE, write: pending && { ...pending, playerId: input.playerId } };
		case 'add':
			return { next: { kind: 'naming', pending }, write: null };
		case 'back':
			if (step.kind !== 'naming') return { next: step, write: null };
			return { next: pending ? { kind: 'player', pending } : IDLE, write: null };
	}
}
