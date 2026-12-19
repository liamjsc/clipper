import { untrack } from 'svelte';
import { call, type Requests } from './tagflow.svelte.ts';
import { allLines, keepSelected, NO_SELECTION, pickLine, removeLines, type Line, type Pick, type Selection } from './timeline.ts';
import { emptyHistory, record, redo, undo, type Entry, type History } from './undo.ts';

/** How long after the last edit a draft's lines are saved. */
export const SAVE_AFTER_MS = 300;

/**
 * A reel's lines as the Highlights page edits them. Every edit replaces `lines` and is one undo
 * step, and the lines are saved to the draft 300 ms after the last one. `settled` is the lines
 * without a drag in progress, which the player plays. A rendered reel's lines are read-only.
 */
export class DraftLines {
	readonly reelId: number;
	readonly editable: boolean;
	lines = $state.raw<Line[]>([]);
	settled = $state.raw<Line[]>([]);
	/** The selected lines. A clip is on a timeline once, so its id names its line. */
	selection = $state.raw<Selection>(NO_SELECTION);
	/** The line the panel and Framing show: the first selected one in timeline order. */
	readonly selected = $derived(this.lines.find((l) => this.selection.ids.has(l.clipId))?.clipId ?? null);
	/** How many lines are selected. Trims, nudges, and tags act on one only. */
	readonly count = $derived(this.selection.ids.size);
	history = $state.raw<History>(emptyHistory());
	/** True from an edit until the save that follows it lands. */
	saving = $state(false);
	/** Lines that left because their clips were deleted, since the page opened the draft. */
	lost = $state(0);
	/** Why the last save or undo step failed, or ''. */
	error = $state('');

	#timer: ReturnType<typeof setTimeout> | undefined;
	#saves = Promise.resolve();
	#edits = 0;
	#stepping = Promise.resolve();

	constructor(reel: { id: number; status: string; lines: readonly Line[]; lostLines: number }) {
		this.reelId = reel.id;
		this.editable = reel.status === 'draft';
		this.lines = [...reel.lines];
		this.settled = this.lines;
		this.lost = reel.lostLines;
	}

	get index(): number {
		return this.lines.findIndex((l) => l.clipId === this.selected);
	}

	/** Selects lines as a click does: one, a toggle (Cmd+click), or a range (Shift+click). */
	select(clipId: number, pick: Pick = 'one'): void {
		this.selection = pickLine(this.selection, this.lines, clipId, pick);
	}

	selectAll(): void {
		this.selection = allLines(this.lines);
	}

	deselect(): void {
		this.selection = NO_SELECTION;
	}

	/** Removes every selected line as one undo step. */
	removeSelected(): void {
		if (!this.count) return;
		this.set(this.count === 1 ? 'remove a line' : `remove ${this.count} lines`, removeLines(this.lines, this.selection.ids));
	}

	/** Replaces the lines as one undo step named `label`. */
	set(label: string, next: Line[]): void {
		this.commit(label, this.lines, next);
	}

	/** Shows lines while a drag is in progress. `commit` at the drag's end records it. */
	preview(next: Line[]): void {
		this.lines = next;
	}

	/**
	 * Records an edit from `before` to `after` and saves it. For an edit that also wrote to the
	 * server, such as new padding, `server` holds the requests that undo and redo run before the lines.
	 */
	commit(label: string, before: Line[], after: Line[] = this.lines, server?: Requests): void {
		if (!this.editable) return;
		const apply = (lines: Line[], write?: () => Promise<unknown>) => async () => {
			await write?.();
			this.#apply(lines);
		};
		this.history = record(this.history, { label, undo: apply(before, server?.undo), redo: apply(after, server?.redo) });
		this.#apply(after);
	}

	/** Records a server write, such as a tag, in the same undo history as the line edits. */
	recordRequests(label: string, server: Requests, refresh: () => Promise<unknown>): void {
		const run = (go: () => Promise<unknown>) => async () => {
			await go();
			await refresh();
		};
		this.history = record(this.history, { label, undo: run(server.undo), redo: run(server.redo) });
	}

	#apply(lines: Line[]): void {
		this.lines = lines;
		this.settled = lines;
		this.selection = keepSelected(this.selection, lines);
		this.#schedule();
	}

	#schedule(): void {
		this.saving = true;
		this.#edits++;
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.flush(), SAVE_AFTER_MS);
	}

	/** Saves now anything waiting, as before leaving the page. Resolves once every save has landed. */
	flush(): Promise<void> {
		clearTimeout(this.#timer);
		const edits = this.#edits;
		const lines = untrack(() => this.lines);
		this.#saves = this.#saves.then(async () => {
			try {
				const saved: { lines: Line[]; dropped: number } = await call('PUT', `/api/reels/${this.reelId}/lines`, lines);
				this.error = '';
				if (saved.dropped) {
					const kept = new Set(saved.lines.map((l) => l.clipId));
					this.lost += saved.dropped;
					this.#apply(this.lines.filter((l) => kept.has(l.clipId)));
					return;
				}
			} catch (e) {
				this.error = e instanceof TypeError ? "Can't reach clipper's server, so the timeline isn't saved." : `Not saved: ${(e as Error).message}`;
			}
			if (edits === this.#edits) this.saving = false;
		});
		return this.#saves;
	}

	/** Steps the history back or forward. Steps run one at a time. A failed step clears the history. */
	step(direction: 'undo' | 'redo'): Promise<string> {
		const run = this.#stepping.then(async () => {
			const next = direction === 'undo' ? undo<Entry>(this.history) : redo<Entry>(this.history);
			if (!next) return `Nothing to ${direction}.`;
			this.history = next.history;
			try {
				await next.entry[direction]();
				return `${direction === 'undo' ? 'Undid' : 'Redid'}: ${next.entry.label}`;
			} catch (e) {
				this.history = emptyHistory();
				return `Could not ${direction} ${next.entry.label}: ${(e as Error).message}. Undo history cleared.`;
			}
		});
		this.#stepping = run.then(() => undefined);
		return run;
	}
}
