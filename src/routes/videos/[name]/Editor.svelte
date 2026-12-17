<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { highlightsUrl } from '$lib/clipFilter';
	import { assignLanes, chipLabel, clipName, clipNumbers, clipTitle, playerNames } from '$lib/clips';
	import Timeline from '$lib/components/Timeline.svelte';
	import { formatFps } from '$lib/format';
	import { isRange, markIn, markOut, NO_MARKS, nudge, type Marks } from '$lib/marks';
	import { Player } from '$lib/scrubber/player.svelte';
	import { sessionUrl, videoUrl } from '$lib/sessions';
	import { formatTimecode, frameCount, frameStart, toFrame } from '$lib/timecode';
	import { IDLE, rankPlayers, scoreFlow, tagInput, tagLabel, type TagInput, type TagStep, type TagWrite } from '$lib/tags';
	import { transportLabel } from '$lib/transport';
	import { emptyHistory, record, redo, undo, type History } from '$lib/undo';
	import { deleteVideo } from '$lib/videos';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const { fps, durationS } = untrack(() => data.source);
	const second = Math.round(fps);
	const player = new Player(fps, frameCount(durationS, fps));
	const source = $derived(data.source);

	/**
	 * The clip the editor acts on. A selected clip is for tagging, playing, and deleting, and the
	 * marks stay free for the next clip. Only `editing` (E) puts a saved clip's span in the marks.
	 */
	type Focus = { kind: 'none' } | { kind: 'selected'; id: number } | { kind: 'editing'; id: number };
	const NO_FOCUS: Focus = { kind: 'none' };

	let video = $state<HTMLVideoElement>();
	let panel = $state<HTMLElement>();
	let marks = $state.raw<Marks>(NO_MARKS);
	let focus = $state.raw<Focus>(NO_FOCUS);
	let flash = $state<number | null>(null);
	let tagStep = $state.raw<TagStep>(IDLE);
	/** The name field's text while a tag waits for its player, and the suggestion Enter and Space pick (-1 for none). */
	let query = $state('');
	let highlight = $state(-1);
	/** The clip playing over and over: the clip `loop` last started, until it is no longer the selected clip. */
	let looping = $state<number | null>(null);

	type ClipRow = (typeof data.clips)[number];
	type PlayerRow = (typeof data.players)[number];
	const actionByKey = $derived(new Map(data.actions.map((a) => [a.key, a])));
	const actionById = $derived(new Map(data.actions.map((a) => [a.id, a])));
	const actionKeys = $derived(data.actions.map((a) => a.key.toUpperCase()).join(' '));
	const selected = $derived(focus.kind === 'none' ? null : focus.id);
	const editing = $derived(focus.kind === 'editing' ? focus.id : null);
	const pending = $derived(tagStep.kind === 'idle' ? null : tagStep.pending);
	/** Assist then Score: after an assist gets its passer, the next name is the scorer's. */
	const flow = $derived(scoreFlow(data.actions));
	const pendingAction = $derived(pending && actionById.get(pending.actionId));
	const fieldLabel = $derived(tagStep.kind === 'scorer' ? 'Scorer' : (pendingAction?.label ?? ''));
	/** Up to six players for the typed name, best match first, recently tagged first (`rankPlayers`). */
	const suggestions = $derived(rankPlayers(query, data.players, data.recent).slice(0, 6));
	const typed = $derived(query.trim());
	/** The player Enter and Space pick. */
	const chosen = $derived(highlight >= 0 ? suggestions[highlight] : undefined);

	const position = $derived(data.sources.findIndex((s) => s.id === source.id));
	const prev = $derived(data.sources[position - 1]);
	const next = $derived(data.sources[position + 1]);

	/** Clips are numbered within their video. Names call players as the whole session does (`playerNames`). */
	const numbers = $derived(clipNumbers(data.clips));
	const shortNames = $derived(playerNames(data.clips.flatMap((c) => c.tags)));
	const names = $derived(new Map(data.clips.map((c) => [c.id, clipName(c.tags, numbers.get(c.id)!, shortNames)])));
	const titles = $derived(new Map(data.clips.map((c) => [c.id, clipTitle(c.tags, numbers.get(c.id)!, shortNames)])));
	/** This video's clips, the only ones the panel and the timeline show. */
	const here = $derived(data.clips.filter((c) => c.sourceId === source.id));
	/** The selected clip, whose controls stay pinned under the clip list. */
	const focused = $derived(selected === null ? undefined : data.clips.find((c) => c.id === selected));
	const bars = $derived.by(() => {
		const lanes = assignLanes(here);
		return here.map((c) => ({
			id: c.id,
			n: numbers.get(c.id)!,
			in: toFrame(c.inS, fps),
			out: toFrame(c.outS, fps),
			lane: lanes.get(c.id) ?? 0,
			name: names.get(c.id) ?? ''
		}));
	});
	const chapterOf = (sourceId: number) => data.sources.find((s) => s.id === sourceId);
	const clipUrl = (clip: ClipRow) => videoUrl(chapterOf(clip.sourceId)!.fileName, clip.id);
	const numberOf = (id: number) => numbers.get(id) ?? 0;

	type Status = { text: string; tone: 'info' | 'hint' | 'error' };
	/** A message about the last event. It shows until the marks, the focus, or the tag step change, then the status line describes them again. */
	let note = $state.raw<(Status & { marks: Marks; focus: Focus; step: TagStep }) | null>(null);
	const status = $derived.by((): Status => {
		if (note && note.marks === marks && note.focus === focus && note.step === tagStep) return note;
		if (tagStep.kind !== 'idle') {
			const scorer = tagStep.kind === 'scorer';
			const esc = scorer ? 'Esc keeps the assist alone' : 'Esc cancels';
			if (chosen) return { text: `${fieldLabel}: Enter or Space picks ${chosen.name}, arrows pick another, ${esc}.`, tone: 'info' };
			if (typed) return { text: `${fieldLabel}: nobody is called ${typed}. Enter adds them and tags them.`, tone: 'info' };
			return scorer
				? { text: 'Scorer: type their name. Enter alone or Esc keeps the assist alone.', tone: 'info' }
				: { text: `${fieldLabel}: type a name. Enter alone saves it with no player, Esc cancels.`, tone: 'info' };
		}
		if (editing !== null) return { text: `Editing clip ${numberOf(editing)}: I O [ ] adjust, Enter saves, Esc cancels.`, tone: 'info' };
		if (isRange(marks)) return { text: 'In and out set. Enter saves a new clip, Esc clears.', tone: 'info' };
		if (marks.in !== null) return { text: `In set at ${formatTimecode(marks.in, fps)}. Press O for out.`, tone: 'info' };
		if (selected !== null) {
			const state = looping === selected ? 'looping, K pauses and plays' : 'selected';
			return { text: `Clip ${numberOf(selected)} ${state}. ${actionKeys} tag it, E edits its span, Del deletes, Enter or Esc deselects.`, tone: 'info' };
		}
		const n = here.length;
		const count = n === 0 ? 'No clips in this file yet' : `${n} ${n === 1 ? 'clip' : 'clips'} in this file, all saved`;
		return { text: `${count}. I and O mark a new clip.`, tone: 'hint' };
	});

	$effect(() => {
		if (!video) return;
		const detach = player.attach(video);
		untrack(() => {
			const query = page.url.searchParams;
			const clip = data.clips.find((c) => c.id === Number(query.get('clip')));
			if (!clip) return;
			if (!query.get('edit')) loop(clip);
			else {
				select(clip);
				edit();
			}
		});
		return detach;
	});

	/** Selects a clip and plays it in a loop, in to out. A clip in another file opens that file, where it loops. */
	function loop(clip: ClipRow) {
		select(clip);
		if (clip.sourceId !== source.id) return;
		looping = clip.id;
		player.loopRange(toFrame(clip.inS, fps), toFrame(clip.outS, fps));
	}

	/**
	 * The loop follows its clip's span when the clip is resized, and stops (pausing playback) once
	 * the clip is no longer the selected one: Esc, another clip, E, a new clip saved, or a delete.
	 */
	$effect(() => {
		if (looping === null) return;
		const clip = focus.kind === 'selected' && focus.id === looping ? data.clips.find((c) => c.id === looping) : undefined;
		untrack(() => {
			if (clip) player.setLoop(toFrame(clip.inS, fps), toFrame(clip.outS, fps));
			else {
				looping = null;
				player.endLoop();
				player.pause();
			}
		});
	});

	/** J and L shuttle out of the loop and keep the clip selected. */
	function shuttle(key: 'j' | 'l') {
		looping = null;
		player.endLoop();
		player.press(key);
	}

	/** Keeps the selected clip's row in view in the clip list. */
	$effect(() => {
		if (selected === null) return;
		panel?.querySelector(`[data-clip-row="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
	});

	function say(text: string, tone: Status['tone'] = 'info') {
		note = { text, tone, marks, focus, step: tagStep };
	}

	async function call(method: string, url: string, body?: unknown) {
		const res = await fetch(url, {
			method,
			headers: body ? { 'content-type': 'application/json' } : undefined,
			body: body ? JSON.stringify(body) : undefined
		});
		if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`);
		return res.status === 204 ? {} : res.json();
	}

	/** The last write that worked. "✓ Saved" shows in the status line, and on its clip's row, for two seconds. */
	let saved = $state.raw<{ clipId: number | null } | null>(null);
	let savedTimer: ReturnType<typeof setTimeout> | undefined;

	function wrote(clipId: number | null) {
		saved = { clipId };
		clearTimeout(savedTimer);
		savedTimer = setTimeout(() => (saved = null), 2000);
	}

	function failed(e: unknown) {
		const reason = e instanceof TypeError ? "can't reach clipper's server" : (e as Error).message;
		saved = null;
		say(`Not saved: ${reason}`, 'error');
	}

	async function api(method: string, url: string, body?: unknown) {
		try {
			return await call(method, url, body);
		} catch (e) {
			failed(e);
			return null;
		}
	}

	/** The editor state an undo puts back, besides the rows on the server. */
	type View = { marks: Marks; focus: Focus };
	type Requests = { undo: () => Promise<unknown>; redo: () => Promise<unknown> };

	let history = $state.raw<History>(emptyHistory());
	let stepping = Promise.resolve();
	let dragFrom: View | null = null;

	const view = (): View => ({ marks, focus });
	function show(v: View) {
		marks = v.marks;
		focus = v.focus;
	}

	/** Records an action: `views` is the editor state before and after it, `server` the requests that reverse and replay its writes. */
	function commit(label: string, views: { before: View; after: View } | null, server?: Requests) {
		history = record(history, {
			label,
			undo: async () => {
				if (server) {
					await server.undo();
					await invalidateAll();
					wrote(null);
				}
				if (views) show(views.before);
			},
			redo: async () => {
				if (server) {
					await server.redo();
					await invalidateAll();
					wrote(null);
				}
				if (views) show(views.after);
			}
		});
	}

	function setMarks(next: Marks, label: string) {
		if (next.in === marks.in && next.out === marks.out) return;
		const before = view();
		marks = next;
		commit(label, { before, after: view() });
	}

	function step(direction: 'undo' | 'redo') {
		if (direction === 'undo' && pendingAction) {
			const { label } = pendingAction;
			cancelTag();
			say(`Cancelled ${label}. Nothing was saved.`);
			return;
		}
		stepping = stepping.then(async () => {
			const next = direction === 'undo' ? undo(history) : redo(history);
			if (!next) {
				say(`Nothing to ${direction}.`, 'hint');
				return;
			}
			history = next.history;
			try {
				await next.entry[direction]();
				say(`${direction === 'undo' ? 'Undid' : 'Redid'}: ${next.entry.label}`);
			} catch (e) {
				history = emptyHistory();
				await invalidateAll();
				say(`Could not ${direction} ${next.entry.label}: ${(e as Error).message}. Undo history cleared.`, 'error');
			}
		});
	}

	type TagRow = ClipRow['tags'][number];
	const findTag = (id: number) => data.clips.flatMap((c) => c.tags).find((t) => t.id === id);
	const tagBody = (t: Pick<TagRow, 'id' | 'actionId' | 'points' | 'playerId'>) => ({
		id: t.id,
		actionId: t.actionId,
		points: t.points,
		playerId: t.playerId
	});

	async function save() {
		if (!isRange(marks)) {
			say(marks.in === null ? 'Mark an in (I) and an out (O) first.' : 'Mark an out (O) first.', 'error');
			return;
		}
		const before = view();
		const old = data.clips.find((c) => c.id === editing);
		const span = { inS: frameStart(marks.in, fps), outS: frameStart(marks.out, fps) };
		const clip = old
			? await api('PATCH', `/api/clips/${old.id}`, span)
			: await api('POST', '/api/clips', { sourceId: source.id, ...span });
		if (!clip) return;
		cancelTag();
		focus = { kind: 'selected', id: clip.id };
		marks = NO_MARKS;
		if (!old) flash = clip.id;
		const views = { before, after: view() };
		await invalidateAll();
		wrote(clip.id);
		const n = numberOf(clip.id);
		if (old) {
			const was = { inS: old.inS, outS: old.outS };
			commit(`update clip ${n}`, views, {
				undo: () => call('PATCH', `/api/clips/${old.id}`, was),
				redo: () => call('PATCH', `/api/clips/${old.id}`, span)
			});
		} else {
			commit(`save clip ${n}`, views, {
				undo: () => call('DELETE', `/api/clips/${clip.id}`),
				redo: () => call('POST', '/api/clips', { id: clip.id, sourceId: source.id, ...span })
			});
		}
		say(old ? `Clip ${n} updated.` : `Clip ${n} saved. Tag it: ${actionKeys}`);
	}

	function select(clip: ClipRow, then = '') {
		if (clip.sourceId !== source.id) {
			goto(`${clipUrl(clip)}${then}`);
			return;
		}
		if (clip.id !== selected) cancelTag();
		if (editing !== null) marks = NO_MARKS;
		focus = { kind: 'selected', id: clip.id };
		player.seek(toFrame(clip.inS, fps));
	}

	/** E: loads the selected clip's span into the marks, so I, O, [ and ] change that clip. */
	function edit() {
		const clip = data.clips.find((c) => c.id === selected);
		if (!clip) {
			say('Select a clip first, then press E to change its in and out.', 'error');
			return;
		}
		cancelTag();
		focus = { kind: 'editing', id: clip.id };
		marks = { in: toFrame(clip.inS, fps), out: toFrame(clip.outS, fps) };
		player.seek(marks.in!);
	}

	function cancelEdit() {
		if (editing === null) return;
		const before = view();
		focus = { kind: 'selected', id: editing };
		marks = NO_MARKS;
		commit('cancel edit', { before, after: view() });
	}

	/** A dragged band edge: the clip's new span, saved at once as one undo step. */
	async function resize(id: number, inFrame: number, outFrame: number) {
		const clip = data.clips.find((c) => c.id === id);
		if (!clip) return;
		const was = { inS: clip.inS, outS: clip.outS };
		const span = { inS: frameStart(inFrame, fps), outS: frameStart(outFrame, fps) };
		if (was.inS === span.inS && was.outS === span.outS) return;
		if (!(await api('PATCH', `/api/clips/${id}`, span))) return;
		await invalidateAll();
		wrote(id);
		const n = numberOf(id);
		commit(`resize clip ${n}`, null, {
			undo: () => call('PATCH', `/api/clips/${id}`, was),
			redo: () => call('PATCH', `/api/clips/${id}`, span)
		});
		say(`Clip ${n} now ${formatTimecode(inFrame, fps)} to ${formatTimecode(outFrame, fps)}.`);
	}

	function deselect() {
		cancelTag();
		if (editing !== null) marks = NO_MARKS;
		focus = NO_FOCUS;
	}

	function clear() {
		if (focus.kind === 'none' && marks.in === null && marks.out === null) return;
		cancelTag();
		const before = view();
		marks = NO_MARKS;
		focus = NO_FOCUS;
		commit('clear marks', { before, after: view() });
	}

	async function remove() {
		const clip = data.clips.find((c) => c.id === selected);
		if (!clip) return;
		const n = numberOf(clip.id);
		if (!confirm(`Delete clip ${n}?`)) return;
		const before = view();
		if (!(await api('DELETE', `/api/clips/${clip.id}`))) return;
		cancelTag();
		focus = NO_FOCUS;
		const views = { before, after: view() };
		await invalidateAll();
		wrote(null);
		const { id, sourceId, inS, outS, note: clipNote, tags } = clip;
		commit(`delete clip ${n}`, views, {
			undo: () => call('POST', '/api/clips', { id, sourceId, inS, outS, note: clipNote, tags: tags.map(tagBody) }),
			redo: () => call('DELETE', `/api/clips/${id}`)
		});
		say(`Clip ${n} deleted.`);
	}

	/** Delete video: asks, deletes it with its clips, and goes to its session, or the Library if the session went too. */
	async function removeVideo() {
		try {
			const deleted = await deleteVideo(source, here.length);
			if (deleted) await goto(deleted.session ? sessionUrl(deleted.session) : '/');
		} catch (e) {
			say(`Not deleted: ${(e as Error).message}`, 'error');
		}
	}

	let tagging = Promise.resolve();
	/** Counts failed tag writes. A write queued behind a failed one assumed it worked, so it is dropped. */
	let failures = 0;

	/**
	 * Moves the tag flow at once and queues the write, so a key pressed while a tag saves already sees
	 * the next step. Writes run one at a time. A failed write puts its step back, so the pick can be
	 * made again. `added` is a player just added for this pick, whom undo removes with the tag.
	 */
	function feed(input: TagInput, added?: PlayerRow) {
		if (input.kind === 'action' && tagStep.kind === 'idle' && selected === null) {
			say('Save or select a clip first, then tag it.', 'error');
			return;
		}
		if (input.kind === 'player' && tagStep.kind === 'idle') {
			say('Pick an action first, then the player.', 'hint');
			return;
		}
		const before = tagStep;
		const { next, write } = tagInput(before, input, selected, flow);
		tagStep = next;
		if (next.kind !== before.kind) {
			query = '';
			highlight = -1;
		}
		if (!write) return;
		const queued = failures;
		tagging = tagging.then(async () => {
			if (queued !== failures) return;
			try {
				await saveTag(write, added);
			} catch (e) {
				failures++;
				if (added) await keepPlayer(added).catch(() => {});
				tagStep = before;
				failed(e);
				return;
			}
			if (tagStep === IDLE) tagged(write.clipId);
		});
	}

	function cancelTag() {
		feed({ kind: 'cancel' });
	}

	function tagged(clipId: number) {
		say(`Clip ${numberOf(clipId)} is now ${names.get(clipId)}. Another action key adds a tag, I and O start the next clip.`);
	}

	const playerBody = (p: PlayerRow) => ({ id: p.id, name: p.name });

	/** Writes a completed tag as one undo step. Undo also removes `added`, a player quick-added for it. */
	async function saveTag(w: TagWrite, added?: PlayerRow) {
		const tag = await call('POST', `/api/clips/${w.clipId}/tags`, { actionId: w.actionId, playerId: w.playerId });
		await invalidateAll();
		wrote(w.clipId);
		const label = tagLabel(findTag(tag.id) ?? { actionLabel: actionById.get(w.actionId)?.label ?? '', points: null, playerName: null });
		const body = tagBody(tag);
		commit(`${added ? `add ${added.name} and ` : ''}tag ${label} on clip ${numberOf(w.clipId)}`, null, {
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

	async function removeTag(tagId: number) {
		const tag = findTag(tagId);
		if (!tag) return;
		if (!(await api('DELETE', `/api/tags/${tagId}`))) return;
		await invalidateAll();
		wrote(tag.clipId);
		commit(`remove ${tagLabel(tag)} from clip ${numberOf(tag.clipId)}`, null, {
			undo: () => call('POST', `/api/clips/${tag.clipId}/tags`, tagBody(tag)),
			redo: () => call('DELETE', `/api/tags/${tagId}`)
		});
	}

	/** A player added for a tag that then failed to save: the player stays, as their own undo step. */
	async function keepPlayer(added: PlayerRow) {
		await invalidateAll();
		wrote(null);
		commit(`add player ${added.name}`, null, {
			undo: () => call('DELETE', `/api/players/${added.id}`),
			redo: () => call('POST', '/api/players', playerBody(added))
		});
	}

	/** Enter on a name no player has: adds them as a player, then tags them. */
	async function addPlayer(name: string) {
		let added: PlayerRow;
		try {
			added = await call('POST', '/api/players', { name });
		} catch (e) {
			failed(e);
			return;
		}
		if (tagStep.kind === 'idle') await keepPlayer(added);
		else feed({ kind: 'player', playerId: added.id }, added);
	}

	const autofocus = (el: HTMLElement) => el.focus();

	/** Moves the highlight through the suggestions, wrapping at either end. */
	function move(by: number) {
		const n = suggestions.length;
		if (n) highlight = highlight < 0 ? (by > 0 ? 0 : n - 1) : (highlight + by + n) % n;
	}

	/**
	 * Keys in the name field. Letters type, and the window's handler ignores text fields, so no
	 * letter reaches the transport keys. Space picks only a match: with none, it types, for a new
	 * player's full name.
	 */
	function fieldKey(e: KeyboardEvent) {
		if (e.altKey) return;
		if (e.metaKey || e.ctrlKey) {
			if (e.key.toLowerCase() === 'z' && !e.shiftKey && !query) {
				e.preventDefault();
				step('undo');
			}
			return;
		}
		if (e.key === 'Escape') feed({ kind: 'cancel' });
		else if (e.key === 'Enter') {
			if (chosen) feed({ kind: 'player', playerId: chosen.id });
			else if (typed) void addPlayer(typed);
			else feed({ kind: 'player', playerId: null });
		} else if (e.key === ' ' && (chosen || !typed)) {
			if (chosen) feed({ kind: 'player', playerId: chosen.id });
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') move(1);
		else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') move(-1);
		else return;
		e.preventDefault();
	}

	/** Leaving the name field ends the step as Esc does, unless the whole window lost focus. */
	function fieldBlur() {
		if (document.hasFocus()) cancelTag();
	}

	/** Shift+I and Shift+O: the playhead to the in or out mark, or with no marks, to the selected clip's. */
	function goTo(which: 'in' | 'out') {
		const clip = data.clips.find((c) => c.id === selected);
		const points = marks.in !== null || marks.out !== null || !clip ? marks : { in: toFrame(clip.inS, fps), out: toFrame(clip.outS, fps) };
		const frame = points[which];
		if (frame === null) say(`No ${which} point to go to. ${which === 'in' ? 'I' : 'O'} marks one.`, 'hint');
		else player.seek(frame);
	}

	/** A click on the timeline outside the selected clip's band deselects it. The click still moves the playhead. */
	function timelineDown(e: PointerEvent) {
		if (focus.kind !== 'selected' || !(e.target instanceof Element)) return;
		const strip = e.target.closest('.timeline');
		if (!strip || e.target.closest('[data-clip], [data-edge], [data-handle]')) return;
		const clip = data.clips.find((c) => c.id === selected);
		const box = strip.getBoundingClientRect();
		const frame = Math.floor(((e.clientX - box.left) / box.width) * player.frames);
		if (clip && frame >= toFrame(clip.inS, fps) && frame < toFrame(clip.outS, fps)) return;
		deselect();
	}

	function nudgeMark(delta: number) {
		const result = nudge(marks, player.frame, delta, player.frames);
		if (!result.moved) return;
		setMarks(result.marks, `nudge ${result.moved}`);
		player.seek(result.marks[result.moved] ?? player.frame);
	}

	const keys: Record<string, (e: KeyboardEvent) => void> = {
		' ': (e) => e.repeat || player.press('k'),
		j: (e) => e.repeat || shuttle('j'),
		k: (e) => e.repeat || player.press('k'),
		l: (e) => e.repeat || shuttle('l'),
		ArrowLeft: (e) => player.step(e.shiftKey ? -second : -1),
		ArrowRight: (e) => player.step(e.shiftKey ? second : 1),
		ArrowUp: () => player.step(10 * second),
		ArrowDown: () => player.step(-10 * second),
		i: () => setMarks(markIn(marks, player.frame), 'set in'),
		o: () => setMarks(markOut(marks, player.frame, fps), 'set out'),
		Enter: () => {
			if (!isRange(marks) && focus.kind === 'selected') deselect();
			else void save();
		},
		e: () => edit(),
		Escape: () => {
			if (tagStep.kind !== 'idle') cancelTag();
			else if (editing !== null) cancelEdit();
			else clear();
		},
		'[': () => nudgeMark(-1),
		']': () => nudgeMark(1),
		Delete: () => void remove(),
		Backspace: () => void remove()
	};

	function onkeydown(e: KeyboardEvent) {
		const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]') !== null;
		if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
			if (typing) return;
			e.preventDefault();
			step(e.shiftKey ? 'redo' : 'undo');
			return;
		}
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (typing) return;
		const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
		const action = actionByKey.get(key);
		if (action) {
			e.preventDefault();
			if (!e.repeat) feed({ kind: 'action', actionId: action.id });
			return;
		}
		if (e.shiftKey && (key === 'i' || key === 'o')) {
			e.preventDefault();
			goTo(key === 'i' ? 'in' : 'out');
			return;
		}
		const run = keys[key];
		if (!run) return;
		e.preventDefault();
		run(e);
	}
</script>

<svelte:window {onkeydown} onpointerdown={timelineDown} />

<div class="editor" data-fps={fps}>
	<section class="main">
		<header class="bar">
			<a class="soft" href={sessionUrl(data.session.id)}>{data.session.name}</a>
			<span class="faint">/</span>
			<span class="mono">{source.fileName}</span>
			<span class="faint about">recording {source.chapterGroup} · chapter {source.chapterIndex} · {formatFps(fps)} fps</span>
			<a class="btn small create" href={highlightsUrl({ sessionIds: [data.session.id], playerIds: [], actionKeys: [] })} data-testid="create-highlight"
				>Create highlight <span class="scope">this session</span></a
			>
			<span class="spacer"></span>
			{#if prev}<a class="btn small" href={videoUrl(prev.fileName)}>‹ {prev.fileName}</a>{/if}
			{#if next}<a class="btn small" href={videoUrl(next.fileName)}>{next.fileName} ›</a>{/if}
			<button class="btn small danger" data-testid="delete-video" onmousedown={(e) => e.preventDefault()} onclick={() => void removeVideo()}>Delete video</button>
		</header>

		{#if source.proxyStatus === 'ready'}
			<div class="stage">
				<!-- svelte-ignore a11y_media_has_caption -->
				<video bind:this={video} src="/media/proxy/{source.id}" preload="auto" playsinline disablepictureinpicture></video>
			</div>

			<div class="readout">
				<span class="tc mono" data-testid="timecode">{formatTimecode(player.shown, fps)}</span>
				<span class="mono soft" data-testid="frame">frame {player.shown} / {player.frames - 1}</span>
				<span class="mono transport" class:live={player.transport.kind !== 'paused'}>{transportLabel(player.transport)}</span>
				<span class="spacer"></span>
				<span class="mark mono" class:set={marks.in !== null}>IN {marks.in === null ? '--:--.--' : formatTimecode(marks.in, fps)}</span>
				<span class="mark mono" class:set={marks.out !== null}>OUT {marks.out === null ? '--:--.--' : formatTimecode(marks.out, fps)}</span>
				<span class="mono soft">{isRange(marks) ? `${((marks.out - marks.in) / fps).toFixed(2)}s` : ''}</span>
				<button
					class="btn save"
					class:shown={isRange(marks)}
					disabled={!isRange(marks)}
					data-testid="save"
					onmousedown={(e) => e.preventDefault()}
					onclick={() => void save()}
				>
					{editing !== null ? 'Update clip' : 'Save clip'} <kbd>↵</kbd>
				</button>
			</div>

			<Timeline
				{player}
				{durationS}
				sprite={data.sprite}
				{marks}
				{bars}
				{selected}
				editing={editing !== null}
				{flash}
				onselect={(id) => {
					const clip = data.clips.find((c) => c.id === id);
					if (clip) loop(clip);
				}}
				onresize={resize}
				onmark={(which, frame) => {
					dragFrom ??= view();
					marks = which === 'in' ? markIn(marks, frame) : markOut(marks, frame, fps);
				}}
				onmarkend={(which) => {
					const before = dragFrom;
					dragFrom = null;
					if (before && (before.marks.in !== marks.in || before.marks.out !== marks.out)) {
						commit(`move ${which}`, { before, after: view() });
					}
				}}
			/>

			<dl class="keys" data-testid="keys">
				<dt>Play</dt>
				<dd>
					<span><kbd>K</kbd><kbd>Space</kbd> play</span>
					<span><kbd>J</kbd><kbd>L</kbd> shuttle</span>
					<span><kbd>←</kbd><kbd>→</kbd> frame</span>
					<span><kbd>⇧</kbd><kbd>←</kbd><kbd>→</kbd> 1 s</span>
					<span><kbd>↓</kbd><kbd>↑</kbd> 10 s</span>
				</dd>
				<dt>Mark</dt>
				<dd>
					<span><kbd>I</kbd><kbd>O</kbd> new clip</span>
					<span><kbd>⇧</kbd><kbd>I</kbd><kbd>O</kbd> go to in, out</span>
					<span><kbd>[</kbd><kbd>]</kbd> nudge</span>
					<span><kbd>Enter</kbd> save</span>
					<span><kbd>Esc</kbd> clear</span>
				</dd>
				<dt>Clip</dt>
				<dd>
					<span><kbd>E</kbd> edit selected</span>
					<span><kbd>S</kbd> then type a name</span>
					<span><kbd>A</kbd> then passer, scorer</span>
					<span><kbd>Enter</kbd><kbd>Esc</kbd> done</span>
					<span><kbd>Del</kbd> delete</span>
					<span><kbd>⌘</kbd><kbd>Z</kbd> undo</span>
					<span><kbd>⌘</kbd><kbd>⇧</kbd><kbd>Z</kbd> redo</span>
				</dd>
			</dl>
		{:else}
			<div class="waiting">
				{#if source.missing}
					<p>This file is missing, and it has no scrubbing proxy.</p>
					<p class="soft">
						{#if source.missing === 'removed'}
							Add its folder or the file back under Footage on the <a href="/import">Import</a> page.
						{:else}
							Put it back at <span class="mono">{source.path}</span>, then open the <a href="/">Videos</a> page.
						{/if}
						clipper rebuilds the proxy then. Its clips are kept.
					</p>
				{:else}
					<p>The scrubbing proxy for this file is {source.proxyStatus}.</p>
					<p class="soft">Progress shows on the <a href="/">Videos</a> page.</p>
				{/if}
			</div>
		{/if}
	</section>

	<aside class="panel" bind:this={panel}>
		<h2>Clips <span class="faint">{here.length}</span></h2>
		<ol class="clips" class:dim={focused !== undefined} data-testid="clip-list">
			{#each here as clip (clip.id)}
				{@const n = numberOf(clip.id)}
				<li class="clip" class:selected={clip.id === selected} class:editing={clip.id === editing} data-clip-row={clip.id}>
					<button class="play" aria-label="Play clip {n}" onmousedown={(e) => e.preventDefault()} onclick={() => loop(clip)}>▶</button>
					<button class="pick" onmousedown={(e) => e.preventDefault()} onclick={() => (clip.id === selected ? deselect() : loop(clip))}>
						<span class="line">
							<span class="n mono">{n}</span>
							<span class="name" data-testid="clip-name">{titles.get(clip.id)}</span>
							{#if saved?.clipId === clip.id}<span class="row-saved" data-testid="row-saved">✓ Saved</span>{/if}
						</span>
						<span class="meta">
							<span class="chips">{#each clip.tags as tag (tag.id)}<span class="chip small">{chipLabel(tag, shortNames)}</span>{:else}<span class="untagged">Untagged</span>{/each}</span>
							<span class="when mono">{formatTimecode(toFrame(clip.inS, fps), fps)} · {(clip.outS - clip.inS).toFixed(1)}s</span>
						</span>
					</button>
				</li>
			{:else}
				<li class="empty soft">No clips yet. Mark an in and an out, then press Enter.</li>
			{/each}
		</ol>
		<div class="focus" class:selected={focused !== undefined} class:editing={editing !== null} data-testid="tagbox">
			{#if focused}
				{@const n = numberOf(focused.id)}
				<div class="fhead" data-testid="focus" data-clip={focused.id}>
					<span class="n mono">{n}</span>
					<span class="name" data-testid="focus-name">{titles.get(focused.id)}</span>
				</div>
				<div class="fmeta">
					<span class="mono">{formatTimecode(toFrame(focused.inS, fps), fps)}</span>
					<span>{(focused.outS - focused.inS).toFixed(1)}s</span>
					<span class="spacer"></span>
					{#if editing === null}
						<button class="btn small" aria-label="Edit clip {n}" onmousedown={(e) => e.preventDefault()} onclick={edit}>Edit · <kbd>E</kbd></button>
						<button class="btn small done" data-testid="done" onmousedown={(e) => e.preventDefault()} onclick={deselect}>Done · <kbd>Esc</kbd></button>
					{/if}
				</div>
				{#if focused.tags.length || pending?.clipId === focused.id}
					<div class="chips">
						{#each focused.tags as tag (tag.id)}
							<span class="chip small">
								{chipLabel(tag, shortNames)}
								<button class="x" aria-label="Remove tag" onclick={() => removeTag(tag.id)}>×</button>
							</span>
						{/each}
						{#if pending?.clipId === focused.id}
							<span class="chip small pending" title="Not saved until you pick a player, or press Enter for none">{pendingAction?.label} ·&nbsp;?</span>
						{/if}
					</div>
				{/if}
			{/if}
			<div class="statusline">
				<p class="status {status.tone}" data-testid="status">{status.text}</p>
				{#if saved}<span class="saved" data-testid="saved">✓ Saved</span>{/if}
			</div>
			<div class="palette" data-testid="palette">
				<div class="prow" class:live={tagStep.kind === 'idle' && selected !== null} data-row="actions">
					<span class="plabel">Tag</span>
					{#each data.actions as a (a.id)}
						<button
							class="pbtn"
							class:on={pending?.actionId === a.id}
							data-action={a.key}
							onmousedown={(e) => e.preventDefault()}
							onclick={() => feed({ kind: 'action', actionId: a.id })}><kbd>{a.key.toUpperCase()}</kbd>{a.label}</button
						>
					{/each}
				</div>
				<div class="prow" class:live={tagStep.kind !== 'idle'} data-row="players">
					{#if tagStep.kind === 'idle'}
						<span class="plabel" data-testid="player-label">Player</span>
						<input class="field name" disabled placeholder="An action key, then a name" aria-label="Player name" />
					{:else}
						<label class="plabel ask" for="tag-name" data-testid="player-label">{fieldLabel}</label>
						<input
							id="tag-name"
							class="field name"
							data-testid="tag-name"
							bind:value={query}
							use:autofocus
							oninput={(e) => (highlight = e.currentTarget.value.trim() ? 0 : -1)}
							onkeydown={fieldKey}
							onblur={fieldBlur}
							placeholder="Type a name"
							autocomplete="off"
							spellcheck="false"
						/>
					{/if}
					{#each suggestions as p, i (p.id)}
						<button
							class="pbtn"
							class:hi={i === highlight}
							data-player={p.id}
							onmousedown={(e) => e.preventDefault()}
							onclick={() => feed({ kind: 'player', playerId: p.id })}>{p.name}</button
						>
					{/each}
					{#if tagStep.kind !== 'idle' && typed && !suggestions.length}
						<button class="pbtn hi" data-add onmousedown={(e) => e.preventDefault()} onclick={() => void addPlayer(typed)}>Add '{typed}'</button>
					{:else if tagStep.kind !== 'idle' && !typed}
						<button class="pbtn" data-none onmousedown={(e) => e.preventDefault()} onclick={() => feed({ kind: 'player', playerId: null })}
							><kbd>↵</kbd>{tagStep.kind === 'scorer' ? 'Assist only' : 'No player'}</button
						>
					{/if}
				</div>
			</div>
		</div>
	</aside>
</div>

<style>
	.editor {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		height: calc(100vh - 44px);
	}
	.main {
		display: flex;
		flex-direction: column;
		min-height: 0;
		padding: 0 12px 10px;
		gap: 8px;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 40px;
		flex: none;
		font-size: 13px;
	}
	.bar a { text-decoration: none; }
	.bar > * { flex: none; white-space: nowrap; }
	.bar > .about { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	/* Below this the recording line has room for a letter or two, so it goes. */
	@media (max-width: 1079px) { .bar > .about { display: none; } }
	.bar > .spacer { flex: 1; }
	.create .scope { color: var(--ink-soft); font-size: 11px; }
	.spacer { flex: 1; }
	.stage {
		position: relative;
		flex: 1;
		min-height: 0;
		background: #000;
		border-radius: var(--radius-sm);
		overflow: hidden;
	}
	video {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}
	.readout {
		display: flex;
		align-items: baseline;
		gap: 14px;
		flex: none;
	}
	.tc { font-size: 26px; font-weight: 600; letter-spacing: 0.02em; }
	.transport { color: var(--ink-faint); }
	.transport.live { color: var(--accent); }
	.mark { color: var(--ink-faint); }
	.mark.set { color: var(--mark); }
	.save {
		visibility: hidden;
		align-self: center;
		background: var(--mark);
		border-color: var(--mark);
		color: var(--mark-ink);
		font-weight: 600;
	}
	.save.shown { visibility: visible; }
	.save kbd { background: none; border-color: var(--mark-ink); color: var(--mark-ink); }
	/* The status line and the tag palette used to sit under the timeline. This block keeps their
	   132 px, so the video keeps the size and place it had. */
	.keys {
		flex: none;
		height: 132px;
		margin: 0;
		display: grid;
		grid-template-columns: 44px 1fr;
		align-content: start;
		gap: 8px 12px;
		padding-top: 4px;
		font-size: 12px;
		color: var(--ink-soft);
	}
	.keys dt { color: var(--ink-faint); line-height: 20px; }
	.keys dd { margin: 0; display: flex; flex-wrap: wrap; gap: 4px 16px; line-height: 20px; }
	.keys kbd { margin-right: 2px; }
	.panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		border-left: 1px solid var(--line);
		background: var(--surface);
		padding: 12px 12px 0;
	}
	h2 { flex: none; font-size: 14px; margin: 4px 0 8px; }
	/*
	 * A sheet over the list's bottom edge. It sits above the dimmed rows, which are their own
	 * stacking contexts. The clip keeps its shadow off the player column beside it.
	 */
	.focus {
		position: relative;
		z-index: 1;
		flex: none;
		display: grid;
		gap: 8px;
		margin: 0 -12px;
		padding: 14px;
		border-top: 1px solid var(--line-strong);
		background: var(--raised);
		box-shadow: 0 -12px 32px rgb(0 0 0 / 55%);
		clip-path: inset(-48px 0 0 0);
	}
	.focus.selected { border-top-color: var(--clip); }
	.focus.editing { border-top-color: var(--mark); }
	.focus.selected .statusline { padding-top: 10px; border-top: 1px solid var(--line); }
	.fhead { display: flex; align-items: baseline; gap: 8px; }
	.fmeta { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--ink-faint); }
	.fmeta .btn kbd { min-width: 0; padding: 0 3px; line-height: 14px; }
	.done { border-color: var(--clip); }
	.statusline { display: flex; align-items: baseline; gap: 10px; }
	.saved, .row-saved { color: var(--ok); white-space: nowrap; }
	.saved { font-size: 12px; }
	.status { flex: 1; min-width: 0; font-size: 13px; line-height: 18px; }
	.status.hint { color: var(--ink-faint); }
	.status.error { color: var(--danger); }
	.waiting { margin: auto; text-align: center; }
	.clips {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: 4px;
		padding-bottom: 8px;
	}
	.clip {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px;
		border: 1px solid var(--line);
		border-left: 3px solid var(--line-strong);
		border-radius: var(--radius-sm);
		background: var(--raised);
	}
	.clip.selected { border-color: var(--clip); border-left-color: var(--clip); background: var(--clip-soft); }
	.dim .clip:not(.selected, :hover) { opacity: 0.55; }
	.clip.editing { border-color: var(--mark); border-left-color: var(--mark); }
	.play, .pick, .x {
		border: none;
		background: none;
		padding: 0;
		cursor: pointer;
	}
	.play { width: 22px; height: 22px; flex: none; border-radius: 4px; color: var(--clip); }
	.play:hover { background: var(--line); }
	.pick { display: grid; gap: 4px; flex: 1; min-width: 0; text-align: left; }
	.line { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
	.name { font-size: 15px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
	.line .name { flex: 1; min-width: 0; }
	.meta { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 6px; font-size: 12px; }
	.untagged { color: var(--ink-faint); line-height: 18px; }
	.when { font-size: 11px; line-height: 18px; color: var(--ink-faint); white-space: nowrap; }
	.n { color: var(--clip); font-weight: 700; }
	.chips { display: flex; flex-wrap: wrap; gap: 3px; }
	.chip.small { height: 18px; padding: 0 6px; font-size: 11px; }
	.chip.pending { border-style: dashed; color: var(--ink-soft); }
	.x { color: var(--ink-faint); font-size: 13px; line-height: 1; }
	.x:hover { color: var(--danger); }
	.empty { font-size: 13px; padding: 8px 0; }
	.palette {
		display: grid;
		gap: 4px;
	}
	.prow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		padding: 4px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		opacity: 0.6;
	}
	.prow.live {
		border-color: var(--accent);
		background: var(--accent-soft);
		opacity: 1;
	}
	.plabel {
		width: 100%;
		font-size: 11px;
		color: var(--ink-soft);
	}
	.plabel.ask { color: var(--accent); font-weight: 600; }
	.prow .name { width: 100%; height: 28px; }
	.pbtn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 26px;
		padding: 0 8px 0 4px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius-sm);
		background: var(--raised);
		font-size: 13px;
		cursor: pointer;
		white-space: nowrap;
	}
	.pbtn:hover { border-color: var(--ink-faint); }
	.pbtn.on, .pbtn.hi { border-color: var(--accent); background: var(--accent); color: var(--accent-ink); font-weight: 600; }
	.pbtn.on kbd { background: none; border-color: var(--accent-ink); color: var(--accent-ink); }
	.pbtn[data-player] { padding: 0 8px; }
</style>
