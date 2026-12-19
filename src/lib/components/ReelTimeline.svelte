<script lang="ts" module>
	import type { SpriteIndex } from '$lib/ffmpeg';

	/** What the strip shows of a line's clip. */
	export type StripClip = { id: number; name: string; sourceId: number; sprite: SpriteIndex | null; sourceFps: number; sourceDurationS: number; offline: boolean };

	/** The draft's song as the music lane shows it: its file name, the reel time of its first sample, and its length if known. */
	export type StripSong = { name: string; startS: number; songS: number | null };
</script>

<script lang="ts">
	import Thumb from '$lib/components/Thumb.svelte';
	import { cropBadge } from '$lib/crop';
	import type { DraftLines } from '$lib/draft.svelte';
	import { clampMusicStart, musicSpan, snapMusicStart, songClock, songTitle } from '$lib/music';
	import type { ReelPlayback } from '$lib/reelplayer.svelte';
	import { REEL_FPS, titleFrames } from '$lib/reels';
	import { rulerTicks } from '$lib/ruler';
	import { formatTimecode } from '$lib/timecode';
	import { lineLength, lineStarts, moveLine, reelTimeOf, stripSegments, timeOfX, timelineDuration, trimLine, xOfTime, type Line, type Pick } from '$lib/timeline';

	/**
	 * `song` adds the music lane under the lines. `songSelected` says whether its bar is selected, and
	 * a press on the bar asks to select it (`onpicksong`). A drag of the bar ends in `onslide` with the
	 * start it began at and the one it ended at.
	 */
	let {
		draft,
		clips,
		titleS,
		playback,
		song = null,
		songSelected = false,
		onpicksong,
		onslide,
		strip = $bindable()
	}: {
		draft: DraftLines;
		clips: ReadonlyMap<number, StripClip>;
		titleS: number;
		playback: ReelPlayback;
		song?: StripSong | null;
		songSelected?: boolean;
		onpicksong?: () => void;
		onslide?: (fromS: number, toS: number) => void;
		strip?: HTMLElement;
	} = $props();

	/** The narrowest a line is drawn, so a 1 s free throw can still be grabbed. */
	const MIN_W = 44;
	/** How far a press moves before it is a reorder drag rather than a click. */
	const SLOP = 4;
	/** The room a ruler label needs, so the last one isn't cut off at the strip's end. */
	const LABEL_W = 40;
	/** The room the hover marker's time needs on its right; nearer the end it shows on the left. */
	const HOVER_W = 72;

	/**
	 * A pointer on the strip. `press` is a button down on a line that hasn't moved yet. `move` drags
	 * the line to a new place, `trim` drags one end of the selected line, and `scrub` moves the
	 * playhead: a press in the scrub lane, or in the lines or music lane off a block. `song` is a
	 * press on the song's bar: `t0` is the reel time under the pointer then, `base` the start it is
	 * slid from (`from` as saved), and `startS` where it is now. Until it passes the slop it is a click.
	 */
	type Drag =
		| { kind: 'none' }
		| { kind: 'press'; index: number; x0: number }
		| { kind: 'move'; index: number; x0: number; dx: number }
		| { kind: 'trim'; index: number; side: 'in' | 'out'; x0: number; pps: number; before: Line[] }
		| { kind: 'scrub' }
		| { kind: 'song'; x0: number; t0: number; from: number; base: number; startS: number; moved: boolean };

	let drag = $state.raw<Drag>({ kind: 'none' });
	let width = $state(0);
	/** Where the pointer hovers over the scrub lane, in px along the track. */
	let hoverX = $state<number | null>(null);

	const titleLen = $derived(titleFrames(titleS) / REEL_FPS);
	const layout = $derived(stripSegments(draft.lines.map(lineLength), titleLen, width, MIN_W, drag.kind === 'trim' ? drag.pps : undefined));
	const offset = $derived(titleLen > 0 ? 1 : 0);
	const blocks = $derived(layout.segments.slice(offset));
	const total = $derived(layout.segments.reduce((w, s) => Math.max(w, s.x + s.w), 0));
	const playheadX = $derived(xOfTime(layout.segments, playback.t));
	const ticks = $derived(rulerTicks(layout.segments).filter((t) => t.x <= total - LABEL_W));
	const clock = (t: number) => formatTimecode(Math.round(t * REEL_FPS), REEL_FPS);

	const reelS = $derived(timelineDuration(draft.lines, titleS));
	const cuts = $derived(lineStarts(draft.lines, titleS));
	const songS = $derived(song?.songS ?? Infinity);
	/** Where the song's first sample shows: its start as dragged, or as saved, held to the reel. */
	const songStart = $derived(drag.kind === 'song' ? drag.startS : song ? clampMusicStart(song.startS, songS, reelS) : 0);
	const plays = $derived(song ? musicSpan(songStart, songS, reelS) : null);
	/** The reel time at `x` px along the track, carried on past either end at the strip's scale, so a song can slide off the start. */
	const timeAt = (x: number) =>
		layout.pps > 0 && x < 0 ? x / layout.pps : layout.pps > 0 && x > total ? reelS + (x - total) / layout.pps : timeOfX(layout.segments, x);

	/** Where a dragged line would land: the lines whose middles it has passed. */
	const target = $derived.by(() => {
		const d = drag;
		if (d.kind !== 'move') return -1;
		const me = blocks[d.index];
		const centre = me.x + me.w / 2 + d.dx;
		return blocks.filter((b, i) => i !== d.index && b.x + b.w / 2 < centre).length;
	});

	/** How far a line slides to open the gap where the dragged line will land. */
	function shift(i: number): number {
		if (drag.kind !== 'move') return 0;
		if (i === drag.index) return drag.dx;
		const w = blocks[drag.index].w;
		if (drag.index < i && i <= target) return -w;
		if (target <= i && i < drag.index) return w;
		return 0;
	}

	const sourceOf = (line: Line) => {
		const c = clips.get(line.clipId);
		return { durationS: c?.sourceDurationS ?? line.outS, fps: c?.sourceFps ?? 30 };
	};
	const playLine = (line: Line) => {
		const c = clips.get(line.clipId);
		return { ...line, sourceId: c?.sourceId ?? 0, fps: c?.sourceFps ?? 30 };
	};
	const localX = (e: PointerEvent) => e.clientX - strip!.getBoundingClientRect().left + strip!.scrollLeft;

	function down(e: PointerEvent) {
		if (e.button !== 0 || !strip) return;
		const el = e.target as HTMLElement;
		const edge = el.closest<HTMLElement>('[data-edge]');
		const block = el.closest<HTMLElement>('[data-line]');
		const bar = el.closest<HTMLElement>('[data-song-bar]');
		strip.setPointerCapture(e.pointerId);
		hoverX = null;
		if (edge && draft.editable) {
			drag = { kind: 'trim', index: draft.index, side: edge.dataset.edge as 'in' | 'out', x0: e.clientX, pps: layout.pps, before: draft.lines };
			e.preventDefault();
		} else if (block) drag = { kind: 'press', index: Number(block.dataset.index), x0: e.clientX };
		else if (bar && song && draft.editable) {
			drag = { kind: 'song', x0: e.clientX, t0: timeAt(localX(e)), from: song.startS, base: songStart, startS: songStart, moved: false };
		} else {
			drag = { kind: 'scrub' };
			playback.seek(timeOfX(layout.segments, localX(e)));
		}
	}

	function move(e: PointerEvent) {
		hoverX = drag.kind === 'none' && (e.target as HTMLElement).closest('[data-scrub]') ? localX(e) : null;
		if (drag.kind === 'press' && draft.editable && Math.abs(e.clientX - drag.x0) > SLOP) drag = { kind: 'move', index: drag.index, x0: drag.x0, dx: 0 };
		if (drag.kind === 'move') drag = { ...drag, dx: e.clientX - drag.x0 };
		else if (drag.kind === 'scrub') playback.seek(timeOfX(layout.segments, localX(e)));
		else if (drag.kind === 'song' && (drag.moved || Math.abs(e.clientX - drag.x0) > SLOP)) {
			const raw = clampMusicStart(drag.base + timeAt(localX(e)) - drag.t0, songS, reelS);
			const snapped = e.altKey ? raw : snapMusicStart(raw, cuts, layout.pps);
			drag = { ...drag, moved: true, startS: snapped === raw ? Math.round(raw * 1000) / 1000 : snapped };
		}
		else if (drag.kind === 'trim') {
			const d = drag;
			const was = d.before[d.index];
			const from = d.side === 'in' ? was.inS : was.outS;
			const line = trimLine(was, d.side, from + (e.clientX - d.x0) / d.pps, sourceOf(was));
			draft.preview(draft.lines.map((l, i) => (i === d.index ? line : l)));
			playback.show(playLine(line), d.side === 'in' ? line.inS : line.outS - 1 / sourceOf(line).fps);
		}
	}

	function up(e: PointerEvent) {
		const d = drag;
		const to = target;
		drag = { kind: 'none' };
		if (d.kind === 'song') {
			draft.deselect();
			onpicksong?.();
			if (d.moved && d.startS !== d.from) onslide?.(d.from, d.startS);
		} else if (d.kind === 'press') {
			const pick: Pick = e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'one';
			draft.select(draft.lines[d.index].clipId, pick);
			if (pick === 'one') playback.seek(timeOfX(layout.segments, localX(e)));
		} else if (d.kind === 'move') {
			draft.select(draft.lines[d.index].clipId);
			if (to !== d.index && to >= 0) draft.set('move a line', moveLine(draft.lines, d.index, to));
		} else if (d.kind === 'trim') {
			const line = draft.lines[d.index];
			if (line.inS === d.before[d.index].inS && line.outS === d.before[d.index].outS) return;
			draft.commit(`trim ${d.side === 'in' ? 'the start' : 'the end'}`, d.before);
			const fps = sourceOf(line).fps;
			playback.seek(reelTimeOf(draft.lines, d.index, d.side === 'in' ? line.inS : line.outS - 1 / fps, titleS));
		}
	}
</script>

<div
	class="strip"
	class:dragging={drag.kind === 'move'}
	class:with-song={song !== null}
	bind:this={strip}
	bind:clientWidth={width}
	tabindex="0"
	role="listbox"
	aria-label="Timeline"
	aria-multiselectable="true"
	aria-activedescendant={draft.selected === null ? undefined : `line-${draft.selected}`}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={() => (drag = { kind: 'none' })}
	onpointerleave={() => (hoverX = null)}
	data-strip
>
	{#if draft.lines.length > 0}
		<div class="track" style:width="{total}px">
			<div class="scrub" aria-hidden="true" data-scrub>
				{#each layout.segments as s, i (i)}
					<span class="tint" class:alt={i % 2 === 1} style:left="{s.x}px" style:width="{s.w}px"></span>
				{/each}
				{#each ticks as t (t.label)}
					<span class="tick mono" style:left="{t.x}px">{t.label}</span>
				{/each}
				{#if hoverX !== null}
					<span class="hover" class:flip={hoverX > total - HOVER_W} style:translate="{hoverX}px 0" data-hover><span class="mono">{clock(timeOfX(layout.segments, hoverX))}</span></span>
				{/if}
			</div>
			<div class="lines">
				{#if titleLen > 0}
					<div class="title" style:left="{layout.segments[0].x}px" style:width="{layout.segments[0].w}px" data-title-block>Title</div>
				{/if}
				{#each draft.lines as line, i (line.clipId)}
					{@const b = blocks[i]}
					{@const clip = clips.get(line.clipId)}
					<div
						id="line-{line.clipId}"
						class="line"
						class:selected={draft.selection.ids.has(line.clipId)}
						class:lifted={drag.kind === 'move' && drag.index === i}
						style:left="{b.x}px"
						style:width="{b.w}px"
						style:translate="{shift(i)}px 0"
						role="option"
						aria-selected={draft.selection.ids.has(line.clipId)}
						data-line={line.clipId}
						data-index={i}
					>
						<span class="body">
							{#if clip}<Thumb id={clip.sourceId} sprite={clip.sprite} seconds={line.inS} height={28} />{/if}
							<span class="text">
								<span class="name">{clip?.name ?? 'Clip'}</span>
								<span class="len mono">{lineLength(line).toFixed(1)} s</span>
							</span>
						</span>
						{#if line.crop}<span class="zoom mono" title="Zoomed in" data-zoom>{cropBadge(line.crop)}</span>{/if}
						{#if clip?.offline && draft.editable}<span class="offline" title="The original isn’t on this disk, so the highlight can’t render" data-offline>offline</span>{/if}
						{#if draft.count === 1 && draft.selected === line.clipId && draft.editable}
							<span class="edge in" data-edge="in" title="Drag to move the start"></span>
							<span class="edge out" data-edge="out" title="Drag to move the end"></span>
						{/if}
					</div>
				{/each}
			</div>
			{#if song && plays}
				<div class="music" class:editable={draft.editable} class:selected={songSelected} class:sliding={drag.kind === 'song' && drag.moved} aria-label="Song" data-music>
					{#each plays.spans as p (p.play)}
						{@const x = xOfTime(layout.segments, p.fromS)}
						<div
							class="play"
							class:repeat={p.play > 0}
							style:left="{x}px"
							style:width="{xOfTime(layout.segments, p.toS) - x}px"
							title={p.play > 0 ? 'The song loops here' : draft.editable ? 'Drag to slide the song against the clips. Click it, then ← → nudge it.' : undefined}
							data-song-bar={p.play}
						>
							{#if p.play === 0}
								{#if plays.skippedS > 0}<span class="from" aria-hidden="true">◂</span>{/if}
								<span class="song-name">{songTitle(song.name)}</span>
								{#if songStart !== 0}<span class="song-at mono" data-song-at>{songStart < 0 ? `from ${songClock(-songStart)} in` : `at ${songClock(songStart)}`}</span>{/if}
							{:else}
								<span class="loop" aria-hidden="true">↻</span>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
			<div class="playhead" style:translate="{playheadX}px 0" data-playhead></div>
		</div>
	{:else}
		<p class="hint faint">Pick clips, then Fill timeline</p>
	{/if}
</div>

<style>
	.strip { position: relative; height: 86px; overflow-x: auto; overflow-y: hidden; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--sunk); cursor: pointer; touch-action: none; user-select: none; }
	.strip:focus-visible { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
	.track { position: relative; height: 100%; min-width: 100%; }
	.scrub { position: absolute; top: 0; left: 0; right: 0; height: 48px; overflow: hidden; border-bottom: 1px solid var(--line); }
	.tint { position: absolute; top: 0; bottom: 0; }
	.tint.alt { background: color-mix(in srgb, var(--raised) 60%, transparent); }
	.tick {
		position: absolute;
		top: 2px;
		padding-left: 4px;
		border-left: 1px solid var(--line-strong);
		font-size: 10px;
		line-height: 14px;
		color: var(--ink-faint);
		white-space: nowrap;
	}
	.hover { position: absolute; top: 0; bottom: 0; left: 0; width: 1px; background: var(--ink-soft); pointer-events: none; }
	.hover span { position: absolute; bottom: 3px; left: 4px; padding: 0 4px; border-radius: 3px; background: var(--raised); color: var(--ink); font-size: 10px; line-height: 14px; white-space: nowrap; }
	.hover.flip span { left: auto; right: 4px; }
	.lines { position: absolute; top: 48px; left: 0; right: 0; bottom: 0; }
	.title {
		position: absolute;
		top: 4px;
		bottom: 4px;
		display: grid;
		place-items: center;
		border: 1px dashed var(--line-strong);
		border-radius: 4px;
		color: var(--ink-faint);
		font-size: 11px;
	}
	.line { position: absolute; top: 3px; bottom: 3px; padding: 0 1px; }
	.body {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 100%;
		padding: 0 6px 0 3px;
		overflow: hidden;
		border: 1px solid var(--line-strong);
		border-radius: 4px;
		background: var(--raised);
	}
	.line:hover .body { border-color: var(--ink-faint); }
	.line.selected .body { border-color: var(--clip); background: var(--clip-soft); box-shadow: inset 0 0 0 1px var(--clip); }
	.lifted { z-index: 2; opacity: 0.9; }
	.lifted .body { box-shadow: 0 6px 18px rgb(0 0 0 / 45%); }
	.dragging .line:not(.lifted) { transition: translate 0.12s; }
	.text { display: grid; min-width: 0; gap: 1px; }
	.name { font-size: 12px; font-weight: 600; line-height: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.len { font-size: 11px; line-height: 13px; color: var(--ink-faint); white-space: nowrap; }
	.offline { position: absolute; bottom: 2px; right: 5px; padding: 0 4px; border: 1px solid var(--line-strong); border-radius: 3px; background: var(--sunk); color: var(--ink-soft); font-size: 10px; font-weight: 600; line-height: 11px; pointer-events: none; }
	.zoom { position: absolute; top: 2px; right: 5px; padding: 0 4px; border-radius: 3px; background: var(--accent); color: var(--accent-ink); font-size: 10px; font-weight: 700; line-height: 12px; pointer-events: none; }
	.edge { position: absolute; top: -2px; bottom: -2px; width: 8px; border-radius: 3px; background: var(--clip); cursor: ew-resize; }
	.edge.in { left: -3px; }
	.edge.out { right: -3px; }
	/* A song's lane comes out of the scrub lane, so the strip still ends above the fold at 1440x900 and 1024x768. */
	.strip.with-song { height: 90px; }
	.with-song .scrub { height: 32px; }
	.with-song .hover span { bottom: 1px; }
	.with-song .lines { top: 32px; bottom: 20px; }
	.music { position: absolute; left: 0; right: 0; bottom: 0; height: 20px; border-top: 1px solid var(--line); }
	.play {
		position: absolute;
		top: 2px;
		bottom: 2px;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 0 6px;
		overflow: hidden;
		border: 1px solid var(--music);
		border-radius: 4px;
		background: var(--music-soft);
		font-size: 11px;
		line-height: 13px;
		white-space: nowrap;
	}
	.play.repeat { border-color: var(--music-soft); background: var(--music-faint); color: var(--ink-faint); }
	.editable .play { cursor: grab; }
	.sliding .play { cursor: grabbing; }
	.music.selected .play:not(.repeat) { box-shadow: inset 0 0 0 1px var(--music); background: color-mix(in srgb, var(--music) 38%, transparent); }
	.from, .loop { color: var(--music); font-size: 10px; }
	.song-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
	.song-at { flex: none; color: var(--ink-soft); font-size: 10px; }
	.playhead { position: absolute; top: 0; bottom: 0; left: -1px; width: 2px; background: var(--accent); pointer-events: none; z-index: 3; }
	.playhead::before { content: ''; position: absolute; top: 0; left: -5px; border: 6px solid transparent; border-top: 8px solid var(--accent); }
	.hint { position: absolute; inset: 0; display: grid; place-items: center; font-size: 13px; }
</style>
