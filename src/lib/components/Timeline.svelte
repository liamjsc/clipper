<script lang="ts">
	import type { SpriteIndex } from '$lib/ffmpeg';
	import type { Marks } from '$lib/marks';
	import type { Player } from '$lib/scrubber/player.svelte';
	import { spriteTile } from '$lib/sprite';
	import { formatClock, formatTimecode } from '$lib/timecode';

	/** A saved clip on this file, in frames. `n` is its number in the session's clip list. */
	export type Bar = { id: number; n: number; in: number; out: number; lane: number; name: string };

	let {
		player,
		durationS,
		sprite,
		marks,
		bars,
		selected,
		editing,
		flash,
		onselect,
		onmark,
		onmarkend,
		onresize
	}: {
		player: Player;
		durationS: number;
		sprite: { url: string; index: SpriteIndex } | null;
		marks: Marks;
		bars: Bar[];
		selected: number | null;
		/** True while the marks hold the selected clip's span (E). Its band then has no edge grips. */
		editing: boolean;
		flash: number | null;
		onselect: (id: number) => void;
		onmark: (which: 'in' | 'out', frame: number) => void;
		onmarkend: (which: 'in' | 'out') => void;
		/** A selected band's edge was dragged to a new span. */
		onresize: (id: number, inFrame: number, outFrame: number) => Promise<void>;
	} = $props();

	const STRIP_H = 64;
	const LANE_H = 6;
	const PREVIEW_H = 90;
	const TIP_HALF = 140;
	const TAB_W = 16;
	const FLAG_W = 15;

	let width = $state(0);
	let hoverX = $state<number | null>(null);
	type Edge = 'in' | 'out';
	/** `offset` keeps a grabbed band edge where the pointer took it, so a click without a move changes nothing. */
	type Drag = { kind: 'playhead' } | { kind: 'mark'; which: Edge } | { kind: 'edge'; which: Edge; offset: number };
	let drag: Drag | null = null;
	/** The band whose edge is being dragged, drawn at its new span until the save lands. */
	let resized = $state<{ id: number; in: number; out: number } | null>(null);
	let left = 0;
	let pendingX = 0;
	let raf = 0;

	const xOf = (frame: number) => (frame / player.frames) * width;
	const frameAt = (x: number) => player.clamp(Math.floor((x / width) * player.frames));

	const tiles = $derived.by(() => {
		if (!sprite || width === 0) return [];
		const tileW = spriteTile(sprite.index, 0, STRIP_H).width;
		const n = Math.ceil(width / tileW);
		return Array.from({ length: n }, (_, i) =>
			spriteTile(sprite.index, (((i + 0.5) * tileW) / width) * durationS, STRIP_H)
		);
	});

	const ticks = $derived.by(() => {
		if (width === 0) return [];
		const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].find((s) => (s / durationS) * width >= 72) ?? 3600;
		const out: { x: number; label: string }[] = [];
		for (let s = 0; s < durationS; s += step) out.push({ x: (s / durationS) * width, label: formatClock(s) });
		return out;
	});

	/** Bars in pixels. A clip's number tab shows when the next band starts at least a tab away. */
	const bands = $derived.by(() => {
		const shown = bars.map((b) => (resized?.id === b.id ? { ...b, in: resized.in, out: resized.out } : b));
		const starts = shown.map((b) => xOf(b.in));
		return shown.map((b) => {
			const x = xOf(b.in);
			const w = Math.max(2, xOf(b.out) - x);
			const next = Math.min(width, ...starts.filter((s) => s > x));
			const label = next - x >= TAB_W;
			return { ...b, x, w, label, hitEnd: Math.max(x + w, label ? x + TAB_W : 0) };
		});
	});

	/** Flags point into the range, or out of it when the range is too narrow to hold both. */
	const outward = $derived(marks.in !== null && marks.out !== null && xOf(marks.out) - xOf(marks.in) < 2 * FLAG_W + 2);

	const hover = $derived.by(() => {
		if (hoverX === null || width === 0) return null;
		const frame = frameAt(hoverX);
		const x = hoverX;
		const clip = bands.find((b) => x >= b.x - 2 && x <= b.hitEnd + 2) ?? null;
		const imgHalf = sprite ? (spriteTile(sprite.index, 0, PREVIEW_H).width + 2) / 2 : 40;
		const half = clip ? Math.max(imgHalf, TIP_HALF) : imgHalf;
		return {
			x: Math.max(half, Math.min(width - half, hoverX)),
			frame,
			clip,
			tile: sprite ? spriteTile(sprite.index, frame / player.fps, PREVIEW_H) : null
		};
	});

	function measure(el: HTMLElement) {
		left = el.getBoundingClientRect().left;
	}

	function queue(clientX: number) {
		pendingX = clientX - left;
		raf ||= requestAnimationFrame(apply);
	}

	function apply() {
		raf = 0;
		if (!drag) return;
		const x = drag.kind === 'edge' ? pendingX - drag.offset : pendingX;
		const frame = frameAt(Math.max(0, Math.min(width - 0.01, x)));
		if (drag.kind === 'playhead') player.scrubTo(frame);
		else if (drag.kind === 'mark') onmark(drag.which, frame);
		else if (resized) {
			resized = drag.which === 'in' ? { ...resized, in: Math.min(frame, resized.out - 1) } : { ...resized, out: Math.max(frame, resized.in + 1) };
			player.scrubEdge(resized[drag.which]);
		}
	}

	function down(e: PointerEvent) {
		if (e.button !== 0) return;
		const el = e.currentTarget as HTMLElement;
		const target = e.target as HTMLElement;
		measure(el);
		const clip = target.closest<HTMLElement>('[data-clip]')?.dataset.clip;
		if (clip) {
			onselect(Number(clip));
			return;
		}
		const edge = target.closest<HTMLElement>('[data-edge]')?.dataset.edge;
		const bar = bars.find((b) => b.id === selected);
		if ((edge === 'in' || edge === 'out') && bar) {
			drag = { kind: 'edge', which: edge, offset: e.clientX - left - xOf(bar[edge]) };
			resized = { id: bar.id, in: bar.in, out: bar.out };
			el.setPointerCapture(e.pointerId);
			player.beginScrub();
			return;
		}
		const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle;
		drag = handle === 'in' || handle === 'out' ? { kind: 'mark', which: handle } : { kind: 'playhead' };
		el.setPointerCapture(e.pointerId);
		if (drag.kind === 'playhead') player.beginScrub();
		queue(e.clientX);
	}

	function move(e: PointerEvent) {
		hoverX = e.clientX - left;
		if (drag) queue(e.clientX);
	}

	function up() {
		if (!drag) return;
		if (raf) {
			cancelAnimationFrame(raf);
			apply();
		}
		const done = drag;
		drag = null;
		if (done.kind === 'mark') {
			onmarkend(done.which);
			return;
		}
		player.endScrub();
		if (done.kind !== 'edge' || !resized) return;
		const r = resized;
		const bar = bars.find((b) => b.id === r.id);
		if (!bar || (bar.in === r.in && bar.out === r.out)) resized = null;
		else void onresize(r.id, r.in, r.out).finally(() => (resized = null));
	}
</script>

<div
	class="timeline"
	bind:clientWidth={width}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onlostpointercapture={up}
	onpointerenter={(e) => measure(e.currentTarget)}
	onpointerleave={() => {
		if (!drag) hoverX = null;
	}}
	role="slider"
	tabindex="-1"
	aria-label="Timeline"
	aria-valuemin={0}
	aria-valuemax={player.frames - 1}
	aria-valuenow={player.frame}
>
	<div class="ruler">
		{#each ticks as t (t.x)}
			<span class="tick mono" style:left="{t.x}px">{t.label}</span>
		{/each}
	</div>

	<div class="track" style:height="{STRIP_H}px">
		<div class="strip">
			{#if sprite}
				{#each tiles as tile, i (i)}
					<div
						class="tile"
						style:width="{tile.width}px"
						style:background-image="url({sprite.url})"
						style:background-size={tile.size}
						style:background-position={tile.position}
					></div>
				{/each}
			{/if}
		</div>
		{#each bands as b (b.id)}
			<div class="band" class:selected={b.id === selected} class:flash={b.id === flash} data-band={b.id} style:left="{b.x}px" style:width="{b.w}px">
				<button class="band-bar" data-clip={b.id} aria-label="Clip {b.n}" style:bottom="{b.lane * LANE_H}px">
					{#if b.label}<span class="band-n mono">{b.n}</span>{/if}
				</button>
				{#if b.id === selected && !editing}
					<div class="grip in" data-edge="in" title="Drag to move clip {b.n}'s in"></div>
					<div class="grip out" data-edge="out" title="Drag to move clip {b.n}'s out"></div>
				{/if}
			</div>
		{/each}
		{#if marks.in !== null && marks.out !== null}
			<div class="range" style:left="{xOf(marks.in)}px" style:width="{xOf(marks.out) - xOf(marks.in)}px"></div>
		{/if}
		{#if marks.in !== null}
			<div class="handle in" class:outward data-handle="in" style:left="{xOf(marks.in)}px" title="In"><span class="flag mono">I</span></div>
		{/if}
		{#if marks.out !== null}
			<div class="handle out" class:outward data-handle="out" style:left="{xOf(marks.out)}px" title="Out"><span class="flag mono">O</span></div>
		{/if}
	</div>

	<div class="playhead" style:transform="translateX({xOf(player.frame)}px)"></div>

	{#if hover}
		<div class="preview" style:transform="translateX({hover.x}px)">
			{#if hover.clip}
				{@const c = hover.clip}
				<div class="tip" data-testid="clip-tip">
					<p><strong>{c.name}</strong></p>
					<p>
						<span class="n mono">{c.n}</span>
						<span class="mono">{formatTimecode(c.in, player.fps)} → {formatTimecode(c.out, player.fps)}</span>
						<span class="soft">{((c.out - c.in) / player.fps).toFixed(1)}s</span>
					</p>
				</div>
			{/if}
			{#if hover.tile && sprite}
				<div
					class="preview-img"
					style:width="{hover.tile.width}px"
					style:height="{hover.tile.height}px"
					style:background-image="url({sprite.url})"
					style:background-size={hover.tile.size}
					style:background-position={hover.tile.position}
				></div>
			{/if}
			<span class="mono">{formatTimecode(hover.frame, player.fps)}</span>
		</div>
	{/if}
</div>

<style>
	.timeline {
		position: relative;
		user-select: none;
		touch-action: none;
		cursor: pointer;
		outline: none;
	}
	.ruler {
		position: relative;
		height: 18px;
		border-bottom: 1px solid var(--line);
		overflow: hidden;
	}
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
	.track { position: relative; }
	.strip {
		display: flex;
		height: 100%;
		overflow: hidden;
		background: var(--sunk);
	}
	.tile {
		flex: none;
		height: 100%;
		background-repeat: no-repeat;
		opacity: 0.85;
	}
	.band {
		position: absolute;
		top: 0;
		bottom: 0;
		background: var(--clip-soft);
		box-shadow: inset 1px 0 0 var(--clip), inset -1px 0 0 var(--clip);
		pointer-events: none;
	}
	.band.selected {
		background: var(--clip-bright);
		box-shadow: inset 0 0 0 2px var(--clip);
	}
	.band.flash { animation: band-flash 1.2s ease-out; }
	@keyframes band-flash {
		0%, 30% { background: var(--clip); box-shadow: 0 0 14px 3px var(--clip); }
	}
	.band-bar {
		position: absolute;
		left: 0;
		right: 0;
		height: 5px;
		padding: 0;
		border: none;
		background: var(--clip);
		cursor: pointer;
		pointer-events: auto;
	}
	.band-n {
		position: absolute;
		left: 0;
		bottom: 0;
		min-width: 15px;
		height: 15px;
		padding: 0 4px;
		border-radius: 0 3px 0 0;
		background: var(--clip);
		color: var(--clip-ink);
		font-size: 10px;
		font-weight: 700;
		line-height: 15px;
	}
	.band-bar:hover { filter: brightness(1.25); }
	.grip {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 9px;
		cursor: ew-resize;
		pointer-events: auto;
		z-index: 1;
	}
	.grip::after {
		content: '';
		position: absolute;
		top: 50%;
		width: 5px;
		height: 22px;
		margin-top: -11px;
		border-radius: 2px;
		background: var(--clip);
		box-shadow: 0 0 0 1px rgb(0 0 0 / 55%);
	}
	.grip.in { left: -9px; }
	.grip.in::after { right: 0; }
	.grip.out { right: -9px; }
	.grip.out::after { left: 0; }
	.grip:hover::after { filter: brightness(1.3); }
	.range {
		position: absolute;
		top: 0;
		bottom: 0;
		border-top: 2px solid var(--mark);
		border-bottom: 2px solid var(--mark);
		background: repeating-linear-gradient(-45deg, var(--mark-soft) 0 2px, transparent 2px 8px);
		pointer-events: none;
	}
	.handle {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 12px;
		margin-left: -6px;
		cursor: ew-resize;
	}
	.handle::before {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: 5px;
		width: 2px;
		background: var(--mark);
		box-shadow: 0 0 0 1px rgb(0 0 0 / 50%);
	}
	.flag {
		position: absolute;
		top: 0;
		width: 15px;
		height: 17px;
		background: var(--mark);
		color: var(--mark-ink);
		font-size: 11px;
		font-weight: 700;
		line-height: 17px;
		text-align: center;
		box-shadow: 0 1px 3px rgb(0 0 0 / 50%);
	}
	.handle.in .flag, .handle.out.outward .flag { left: 6px; right: auto; border-radius: 0 3px 3px 0; }
	.handle.out .flag, .handle.in.outward .flag { right: 6px; left: auto; border-radius: 3px 0 0 3px; }
	.playhead {
		position: absolute;
		top: 0;
		bottom: 0;
		left: -1px;
		width: 2px;
		background: var(--accent);
		pointer-events: none;
		will-change: transform;
	}
	.playhead::before {
		content: '';
		position: absolute;
		top: 0;
		left: -5px;
		border: 6px solid transparent;
		border-top: 8px solid var(--accent);
	}
	.preview {
		position: absolute;
		left: 0;
		bottom: calc(100% + 6px);
		display: grid;
		justify-items: center;
		gap: 2px;
		pointer-events: none;
		translate: -50% 0;
	}
	.preview-img {
		border: 1px solid var(--line-strong);
		border-radius: 3px;
		background-repeat: no-repeat;
		box-shadow: 0 4px 16px rgb(0 0 0 / 60%);
	}
	.preview > span {
		padding: 1px 6px;
		border-radius: 3px;
		background: var(--raised);
		font-size: 11px;
	}
	.tip {
		max-width: 280px;
		padding: 5px 8px;
		border: 1px solid var(--clip);
		border-radius: var(--radius-sm);
		background: var(--raised);
		font-size: 12px;
		box-shadow: 0 4px 16px rgb(0 0 0 / 60%);
	}
	.tip p { display: flex; flex-wrap: wrap; gap: 0 8px; }
	.tip strong { color: var(--clip); }
	.tip .n { color: var(--clip); font-weight: 700; }
</style>
