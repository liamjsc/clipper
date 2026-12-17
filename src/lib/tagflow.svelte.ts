import { IDLE, rankPlayers, scoreFlow, tagInput, tagLabel, type Pending, type ScoreFlow, type TagInput, type TagStep, type TagWrite } from './tags.ts';

/** Sends a JSON request to clipper's server. Throws the server's message when it refuses. */
export async function call(method: string, url: string, body?: unknown) {
	const res = await fetch(url, {
		method,
		headers: body ? { 'content-type': 'application/json' } : undefined,
		body: body ? JSON.stringify(body) : undefined
	});
	if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`);
	return res.status === 204 ? {} : res.json();
}

export type FlowAction = { id: number; key: string; label: string };
export type FlowPlayer = { id: number; name: string };
export type FlowTag = { id: number; clipId: number; actionId: number; points: number | null; playerId: number | null; actionLabel: string; playerName: string | null };
export type Tone = 'info' | 'hint' | 'error';
export type Requests = { undo: () => Promise<unknown>; redo: () => Promise<unknown> };

/** What the tag flow needs from the page it runs on. */
export type TagFlowHost = {
	actions: () => readonly FlowAction[];
	players: () => readonly FlowPlayer[];
	/** Player ids, most recently tagged first. */
	recent: () => readonly number[];
	/** The clip a new action tags, or null. */
	target: () => number | null;
	/** Every tag the page shows, as it was last loaded. */
	tags: () => readonly FlowTag[];
	/** Loads the clips, tags, and players again after a write. */
	refresh: () => Promise<unknown>;
	/** Records an undo step whose requests reverse and replay a write. */
	commit: (label: string, server: Requests) => void;
	/** Cmd+Z in the empty name field. */
	undo: () => void;
	/** How undo labels call a clip: "clip 4". */
	clipLabel: (clipId: number) => string;
	say: (text: string, tone?: Tone) => void;
	wrote: (clipId: number | null) => void;
	failed: (e: unknown) => void;
	/** A tag step finished and every write in it worked. */
	tagged: (clipId: number) => void;
};

const tagBody = (t: Pick<FlowTag, 'id' | 'actionId' | 'points' | 'playerId'>) => ({ id: t.id, actionId: t.actionId, points: t.points, playerId: t.playerId });
const playerBody = (p: FlowPlayer) => ({ id: p.id, name: p.name });

/**
 * The type-to-tag flow the editor and the Highlights timeline share. An action (its key or button)
 * opens the name field for the target clip, typing ranks the players, and Enter or Space picks one.
 * `tagInput` decides each step. Writes go through the tag endpoints one at a time, each one an
 * undo step on the host.
 */
export class TagFlow {
	step = $state.raw<TagStep>(IDLE);
	/** The name field's text while a tag waits for its player. */
	query = $state('');
	/** The suggestion Enter and Space pick, or -1 for none. */
	highlight = $state(-1);

	readonly #host: TagFlowHost;
	#tagging = Promise.resolve();
	/** Counts failed tag writes. A write queued behind a failed one assumed it worked, so it is dropped. */
	#failures = 0;

	readonly pending: Pending | null;
	/** Assist then Score: after an assist gets its passer, the next name is the scorer's. */
	readonly flow: ScoreFlow | null;
	readonly pendingAction: FlowAction | null | undefined;
	readonly fieldLabel: string;
	/** Up to six players for the typed name, best match first, recently tagged first (`rankPlayers`). */
	readonly suggestions: FlowPlayer[];
	readonly typed: string;
	/** The player Enter and Space pick. */
	readonly chosen: FlowPlayer | undefined;
	/** What the status line says while a tag waits for its player, or null when no tag does. */
	readonly prompt: { text: string; tone: Tone } | null;

	constructor(host: TagFlowHost) {
		this.#host = host;
		this.pending = $derived(this.step.kind === 'idle' ? null : this.step.pending);
		this.flow = $derived(scoreFlow(host.actions()));
		this.pendingAction = $derived(this.pending && host.actions().find((a) => a.id === this.pending!.actionId));
		this.fieldLabel = $derived(this.step.kind === 'scorer' ? 'Scorer' : (this.pendingAction?.label ?? ''));
		this.suggestions = $derived(rankPlayers(this.query, host.players(), host.recent()).slice(0, 6));
		this.typed = $derived(this.query.trim());
		this.chosen = $derived(this.highlight >= 0 ? this.suggestions[this.highlight] : undefined);
		this.prompt = $derived.by(() => {
			if (this.step.kind === 'idle') return null;
			const scorer = this.step.kind === 'scorer';
			const esc = scorer ? 'Esc keeps the assist alone' : 'Esc cancels';
			if (this.chosen) return { text: `${this.fieldLabel}: Enter or Space picks ${this.chosen.name}, arrows pick another, ${esc}.`, tone: 'info' as const };
			if (this.typed) return { text: `${this.fieldLabel}: nobody is called ${this.typed}. Enter adds them and tags them.`, tone: 'info' as const };
			return scorer
				? { text: 'Scorer: type their name. Enter alone or Esc keeps the assist alone.', tone: 'info' as const }
				: { text: `${this.fieldLabel}: type a name. Enter alone saves it with no player, Esc cancels.`, tone: 'info' as const };
		});
	}

	/**
	 * Moves the tag flow at once and queues the write, so a key pressed while a tag saves already sees
	 * the next step. Writes run one at a time. A failed write puts its step back, so the pick can be
	 * made again. `added` is a player just added for this pick, whom undo removes with the tag.
	 */
	feed(input: TagInput, added?: FlowPlayer): void {
		const host = this.#host;
		if (input.kind === 'action' && this.step.kind === 'idle' && host.target() === null) {
			host.say('Save or select a clip first, then tag it.', 'error');
			return;
		}
		if (input.kind === 'player' && this.step.kind === 'idle') {
			host.say('Pick an action first, then the player.', 'hint');
			return;
		}
		const before = this.step;
		const { next, write } = tagInput(before, input, host.target(), this.flow);
		this.step = next;
		if (next.kind !== before.kind) {
			this.query = '';
			this.highlight = -1;
		}
		if (!write) return;
		const queued = this.#failures;
		this.#tagging = this.#tagging.then(async () => {
			if (queued !== this.#failures) return;
			try {
				await this.#save(write, added);
			} catch (e) {
				this.#failures++;
				if (added) await this.#keepPlayer(added).catch(() => {});
				this.step = before;
				host.failed(e);
				return;
			}
			if (this.step === IDLE) host.tagged(write.clipId);
		});
	}

	cancel(): void {
		this.feed({ kind: 'cancel' });
	}

	/** Writes a completed tag as one undo step. Undo also removes `added`, a player quick-added for it. */
	async #save(w: TagWrite, added?: FlowPlayer): Promise<void> {
		const host = this.#host;
		const tag = await call('POST', `/api/clips/${w.clipId}/tags`, { actionId: w.actionId, playerId: w.playerId });
		await host.refresh();
		host.wrote(w.clipId);
		const saved = host.tags().find((t) => t.id === tag.id);
		const label = tagLabel(saved ?? { actionLabel: host.actions().find((a) => a.id === w.actionId)?.label ?? '', points: null, playerName: null });
		const body = tagBody(tag);
		host.commit(`${added ? `add ${added.name} and ` : ''}tag ${label} on ${host.clipLabel(w.clipId)}`, {
			undo: async () => {
				await call('DELETE', `/api/tags/${tag.id}`);
				if (added) await call('DELETE', `/api/players/${added.id}`);
			},
			redo: async () => {
				if (added) await call('POST', '/api/players', playerBody(added));
				await call('POST', `/api/clips/${w.clipId}/tags`, body);
			}
		});
	}

	async removeTag(tagId: number): Promise<void> {
		const host = this.#host;
		const tag = host.tags().find((t) => t.id === tagId);
		if (!tag) return;
		try {
			await call('DELETE', `/api/tags/${tagId}`);
		} catch (e) {
			host.failed(e);
			return;
		}
		await host.refresh();
		host.wrote(tag.clipId);
		host.commit(`remove ${tagLabel(tag)} from ${host.clipLabel(tag.clipId)}`, {
			undo: () => call('POST', `/api/clips/${tag.clipId}/tags`, tagBody(tag)),
			redo: () => call('DELETE', `/api/tags/${tagId}`)
		});
	}

	/** A player added for a tag that then failed to save: the player stays, as their own undo step. */
	async #keepPlayer(added: FlowPlayer): Promise<void> {
		const host = this.#host;
		await host.refresh();
		host.wrote(null);
		host.commit(`add player ${added.name}`, {
			undo: () => call('DELETE', `/api/players/${added.id}`),
			redo: () => call('POST', '/api/players', playerBody(added))
		});
	}

	/** Enter on a name no player has: adds them as a player, then tags them. */
	async addPlayer(name: string): Promise<void> {
		let added: FlowPlayer;
		try {
			added = await call('POST', '/api/players', { name });
		} catch (e) {
			this.#host.failed(e);
			return;
		}
		if (this.step.kind === 'idle') await this.#keepPlayer(added);
		else this.feed({ kind: 'player', playerId: added.id }, added);
	}

	/** Moves the highlight through the suggestions, wrapping at either end. */
	move(by: number): void {
		const n = this.suggestions.length;
		if (n) this.highlight = this.highlight < 0 ? (by > 0 ? 0 : n - 1) : (this.highlight + by + n) % n;
	}

	/**
	 * Keys in the name field. Letters type, and the page's own key handler ignores text fields, so no
	 * letter reaches its shortcuts. Space picks only a match: with none, it types, for a new player's
	 * full name.
	 */
	fieldKey(e: KeyboardEvent): void {
		if (e.altKey) return;
		if (e.metaKey || e.ctrlKey) {
			if (e.key.toLowerCase() === 'z' && !e.shiftKey && !this.query) {
				e.preventDefault();
				this.#host.undo();
			}
			return;
		}
		if (e.key === 'Escape') this.feed({ kind: 'cancel' });
		else if (e.key === 'Enter') {
			if (this.chosen) this.feed({ kind: 'player', playerId: this.chosen.id });
			else if (this.typed) void this.addPlayer(this.typed);
			else this.feed({ kind: 'player', playerId: null });
		} else if (e.key === ' ' && (this.chosen || !this.typed)) {
			if (this.chosen) this.feed({ kind: 'player', playerId: this.chosen.id });
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') this.move(1);
		else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') this.move(-1);
		else return;
		e.preventDefault();
	}

	/** Leaving the name field ends the step as Esc does, unless the whole window lost focus. */
	fieldBlur(): void {
		if (document.hasFocus()) this.cancel();
	}
}
