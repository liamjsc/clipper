import { ACTION_LABELS, type Action } from './domain.ts';

export type TagLike = { action: Action; points: number | null; playerName: string | null };

/** `Score 3 · Liam`, `Assist · Ben`, `Block`. */
export function tagLabel(t: TagLike): string {
	const head = t.action === 'score' && t.points ? `${ACTION_LABELS.score} ${t.points}` : ACTION_LABELS[t.action];
	return t.playerName ? `${head} · ${t.playerName}` : head;
}

/** What the tag prompt waits for after an action key. */
export type Prompt = { kind: 'idle' } | { kind: 'points'; tagId: number } | { kind: 'player'; tagId: number };

export type TagPatch = { points?: 2 | 3; playerId?: number };

export type KeyResult = { consumed: boolean; next: Prompt; patch?: { tagId: number } & TagPatch };

export function promptAfter(action: Action, tagId: number): Prompt {
	return action === 'score' ? { kind: 'points', tagId } : { kind: 'player', tagId };
}

/**
 * Feeds a key to the prompt. While asking for points, 2 and 3 set them and any other player
 * hotkey skips straight to the player. Any key the prompt can't use closes it and passes through.
 */
export function promptKey(prompt: Prompt, key: string, hotkeys: ReadonlyMap<string, number>): KeyResult {
	if (prompt.kind === 'idle') return { consumed: false, next: prompt };
	const { tagId } = prompt;
	if (prompt.kind === 'points' && (key === '2' || key === '3')) {
		return { consumed: true, next: { kind: 'player', tagId }, patch: { tagId, points: Number(key) as 2 | 3 } };
	}
	const playerId = hotkeys.get(key);
	if (playerId !== undefined) {
		return { consumed: true, next: { kind: 'idle' }, patch: { tagId, playerId } };
	}
	if (/^[0-9]$/.test(key)) return { consumed: true, next: prompt };
	return { consumed: false, next: { kind: 'idle' } };
}
