export type TagLike = { actionLabel: string; points: number | null; playerName: string | null };

/** `Score 3 · Liam`, `Assist · Ben`, `Block`. Points come only from tags made before round 2. */
export function tagLabel(t: TagLike): string {
	const head = t.points ? `${t.actionLabel} ${t.points}` : t.actionLabel;
	return t.playerName ? `${head} · ${t.playerName}` : head;
}

/** What the tag prompt waits for after an action key. */
export type Prompt = { kind: 'idle' } | { kind: 'player'; tagId: number };

export type KeyResult = { consumed: boolean; next: Prompt; patch?: { tagId: number; playerId: number } };

/** Feeds a key to the prompt. Any key the prompt can't use closes it and passes through. */
export function promptKey(prompt: Prompt, key: string, hotkeys: ReadonlyMap<string, number>): KeyResult {
	if (prompt.kind === 'idle') return { consumed: false, next: prompt };
	const { tagId } = prompt;
	const playerId = hotkeys.get(key);
	if (playerId !== undefined) return { consumed: true, next: { kind: 'idle' }, patch: { tagId, playerId } };
	if (/^[0-9]$/.test(key)) return { consumed: true, next: prompt };
	return { consumed: false, next: { kind: 'idle' } };
}
