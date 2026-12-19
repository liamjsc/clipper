<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { highlightsUrl } from '$lib/clipFilter';
	import { assignLanes, chipLabel, clipName, clipNumbers, clipTitle, playerNames } from '$lib/clips';
	import CropOverlay from '$lib/components/CropOverlay.svelte';
	import FramingControls from '$lib/components/FramingControls.svelte';
	import Timeline from '$lib/components/Timeline.svelte';
	import { boxTransform, cropBadge, letterbox, rectAt, sameCrop, ZOOM_STEP, zoomRect, zoomStep, type Crop, type CropEnd, type Rect } from '$lib/crop';
	import { formatFps } from '$lib/format';
	import { isRange, markIn, markOut, NO_MARKS, nudge, type Marks } from '$lib/marks';
	import { Player } from '$lib/scrubber/player.svelte';
	import { sessionUrl, videoUrl } from '$lib/sessions';
	import { formatTimecode, frameCount, frameStart, toFrame } from '$lib/timecode';
	import TagChips from '$lib/components/TagChips.svelte';
	import TagPalette from '$lib/components/TagPalette.svelte';
	import { call, TagFlow } from '$lib/tagflow.svelte';
	import type { TagStep } from '$lib/tags';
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
	/** The clip playing over and over: the clip `loop` last started, until it is no longer the selected clip. */
	let looping = $state<number | null>(null);

	/**
	 * What the stage shows of the selected clip's framing. `off` is the full frame, which scrubbing
	 * and marking need. `frame` draws the rect at one end over the full frame to adjust it, and
	 * `result` wears the crop as the reel will. A change to the focus or the marks turns it off.
	 */
	type Framing = { kind: 'off' } | { kind: 'frame'; end: CropEnd } | { kind: 'result' };
	const FRAMING_OFF: Framing = { kind: 'off' };
	let framing = $state.raw<Framing>(FRAMING_OFF);
	/** A crop the stage shows before the clip's row has it: during a drag or a burst of scrolls, and while its save is in flight. */
	let shownCrop = $state.raw<{ clipId: number; crop: Crop | null } | null>(null);
	let stageWidth = $state(0);
	let stageHeight = $state(0);

	type ClipRow = (typeof data.clips)[number];
	const actionByKey = $derived(new Map(data.actions.map((a) => [a.key, a])));
	const actionKeys = $derived(data.actions.map((a) => a.key.toUpperCase()).join(' '));
	const selected = $derived(focus.kind === 'none' ? null : focus.id);
	const editing = $derived(focus.kind === 'editing' ? focus.id : null);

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
	const focusedCrop = $derived(focused ? (shownCrop?.clipId === focused.id ? shownCrop.crop : focused.crop) : null);
	/** The selected clip's frames in this video, [in, out). */
	const span = $derived(focused?.sourceId === source.id ? { in: toFrame(focused.inS, fps), out: toFrame(focused.outS, fps) } : null);
	const inClip = (frame: number) => span !== null && frame >= span.in && frame < span.out;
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
		if (note && note.marks === marks && note.focus === focus && note.step === tagFlow.step) return note;
		if (tagFlow.prompt) return tagFlow.prompt;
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
		note = { text, tone, marks, focus, step: tagFlow.step };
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
		if (direction === 'undo' && tagFlow.pendingAction) {
			const { label } = tagFlow.pendingAction;
			tagFlow.cancel();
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
		tagFlow.cancel();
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
		if (clip.id !== selected) tagFlow.cancel();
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
		tagFlow.cancel();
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
		tagFlow.cancel();
		if (editing !== null) marks = NO_MARKS;
		focus = NO_FOCUS;
	}

	function clear() {
		if (focus.kind === 'none' && marks.in === null && marks.out === null) return;
		tagFlow.cancel();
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
		tagFlow.cancel();
		focus = NO_FOCUS;
		const views = { before, after: view() };
		await invalidateAll();
		wrote(null);
		const { id, sourceId, inS, outS, note: clipNote, crop, tags } = clip;
		commit(`delete clip ${n}`, views, {
			undo: () => call('POST', '/api/clips', { id, sourceId, inS, outS, note: clipNote, crop, tags: tags.map(tagBody) }),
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

	$effect(() => {
		void focus;
		void marks;
		untrack(() => (framing = FRAMING_OFF));
	});

	/** Playing shows the result. */
	$effect(() => {
		const playing = player.transport.kind !== 'paused';
		untrack(() => {
			if (playing && framing.kind === 'frame') framing = { kind: 'result' };
		});
	});

	/** Picks the end to frame and pauses there: a move's end always, a hold only when the playhead is outside the clip. Null shows the result. */
	function frameAt(end: CropEnd | null) {
		if (!span) return;
		if (!end) {
			framing = { kind: 'result' };
			return;
		}
		framing = { kind: 'frame', end };
		player.pause();
		if (!focusedCrop?.end && inClip(player.frame)) return;
		player.seek(end === 'start' ? span.in : span.out - 1);
	}

	/** Saves the selected clip's crop as one undo step back to `was`, what it showed before. The stage shows it at once. */
	async function setCrop(label: string, next: Crop | null, was: Crop | null) {
		const clip = focused;
		if (!clip) return;
		shownCrop = { clipId: clip.id, crop: next };
		if (!sameCrop(next, was) && (await api('PATCH', `/api/clips/${clip.id}`, { crop: next }))) {
			await invalidateAll();
			wrote(clip.id);
			commit(label, null, {
				undo: () => call('PATCH', `/api/clips/${clip.id}`, { crop: was }),
				redo: () => call('PATCH', `/api/clips/${clip.id}`, { crop: next })
			});
		}
		if (shownCrop?.clipId === clip.id && shownCrop.crop === next) shownCrop = null;
	}

	/** The crop before a drag or a burst of scrolls on the overlay began, so the gesture saves once, as one undo step. */
	let gestureFrom: Crop | null = null;
	function frameEnd(end: CropEnd, rect: Rect, live: boolean) {
		const crop = focusedCrop;
		if (!focused || !crop) return;
		const next = { ...crop, [end]: rect };
		if (live) {
			gestureFrom ??= crop;
			shownCrop = { clipId: focused.id, crop: next };
			return;
		}
		const before = gestureFrom ?? crop;
		gestureFrom = null;
		void setCrop('frame the clip', next, before);
	}

	/** The rect the overlay frames: while framing an end, paused, with the playhead in the clip. */
	const overlay = $derived.by(() => {
		const crop = focusedCrop;
		if (framing.kind !== 'frame' || !crop || player.transport.kind !== 'paused' || !inClip(player.frame)) return null;
		const end = framing.end;
		return { rect: end === 'end' && crop.end ? crop.end : crop.start, onchange: (rect: Rect, live: boolean) => frameEnd(end, rect, live) };
	});
	const zoomBy = (steps: number) => overlay?.onchange(zoomRect(overlay.rect, zoomStep(overlay.rect) + steps * ZOOM_STEP), false);
	const frame = $derived(letterbox({ width: stageWidth, height: stageHeight }));
	/** The video's transform while it shows the result: the crop at the frame on screen, inside the clip. */
	const zoomed = $derived.by(() => {
		const crop = focusedCrop;
		if (framing.kind !== 'result' || !crop || !span || !inClip(player.shown)) return null;
		return boxTransform(rectAt(crop, (player.shown - span.in) / (span.out - span.in)), frame);
	});

	const tagFlow = new TagFlow({
		actions: () => data.actions,
		players: () => data.players,
		recent: () => data.recent,
		target: () => selected,
		tags: () => data.clips.flatMap((c) => c.tags),
		refresh: invalidateAll,
		commit: (label, server) => commit(label, null, server),
		undo: () => step('undo'),
		clipLabel: (clipId) => `clip ${numberOf(clipId)}`,
		say,
		wrote,
		failed,
		tagged: (clipId) => say(`Clip ${numberOf(clipId)} is now ${names.get(clipId)}. Another action key adds a tag, I and O start the next clip.`)
	});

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
			if (tagFlow.step.kind !== 'idle') tagFlow.cancel();
			else if (framing.kind !== 'off') framing = FRAMING_OFF;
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
		if (overlay && ['+', '=', '-', '_'].includes(e.key)) {
			e.preventDefault();
			zoomBy(e.key === '+' || e.key === '=' ? 1 : -1);
			return;
		}
		const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
		const action = actionByKey.get(key);
		if (action) {
			e.preventDefault();
			if (!e.repeat) tagFlow.feed({ kind: 'action', actionId: action.id });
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
			{#if source.missing === 'gone'}
				<p class="offline" data-testid="offline">
					The original isn’t on this disk. Scrubbing and tagging work; a highlight that uses this video can’t render until the file is back under raw/.
				</p>
			{/if}
			<div class="stage" bind:clientWidth={stageWidth} bind:clientHeight={stageHeight}>
				<!-- svelte-ignore a11y_media_has_caption -->
				<video
					bind:this={video}
					src="/media/proxy/{source.id}"
					preload="auto"
					playsinline
					disablepictureinpicture
					style:transform={zoomed?.transform}
					style:transform-origin={zoomed?.origin}
				></video>
				{#if zoomed}<div class="mask" style:left="{frame.left}px" style:top="{frame.top}px" style:width="{frame.width}px" style:height="{frame.height}px"></div>{/if}
				{#if overlay}
					<div class="frame" style:left="{frame.left}px" style:top="{frame.top}px" style:width="{frame.width}px" style:height="{frame.height}px">
						<CropOverlay rect={overlay.rect} {source} onchange={overlay.onchange} />
					</div>
				{/if}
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
							Put it back anywhere under raw/, then open the <a href="/">Videos</a> page.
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
							{#if clip.crop}<span class="zoom mono" title="Zoomed in highlights" data-zoom>{cropBadge(clip.crop)}</span>{/if}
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
				<TagChips flow={tagFlow} clipId={focused.id} tags={focused.tags} label={(tag) => chipLabel(tag, shortNames)} />
				<FramingControls
					crop={focusedCrop}
					{source}
					editing={framing.kind === 'frame' ? framing.end : null}
					onedit={frameAt}
					onset={(label, next) => void setCrop(label, next, focusedCrop)}
					note="Applies in highlights. Exports stay full frame."
					collapsible
				/>
			{/if}
			<div class="statusline">
				<p class="status {status.tone}" data-testid="status">{status.text}</p>
				{#if saved}<span class="saved" data-testid="saved">✓ Saved</span>{/if}
			</div>
			<TagPalette flow={tagFlow} actions={data.actions} live={tagFlow.step.kind === 'idle' && selected !== null} />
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
	.offline { flex: none; font-size: 13px; color: var(--ink-soft); }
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
	.frame { position: absolute; }
	/* The zoomed picture spills past the frame. This covers the stage outside it. */
	.mask { position: absolute; box-shadow: 0 0 0 100vmax #000; pointer-events: none; }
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
	.play, .pick {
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
	.zoom { flex: none; align-self: center; padding: 0 4px; border-radius: 3px; background: var(--accent); color: var(--accent-ink); font-size: 10px; font-weight: 700; line-height: 14px; }
	.chips { display: flex; flex-wrap: wrap; gap: 3px; }
	.chip.small { height: 18px; padding: 0 6px; font-size: 11px; }
	.empty { font-size: 13px; padding: 8px 0; }
</style>
