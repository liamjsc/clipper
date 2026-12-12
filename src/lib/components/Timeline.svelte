<script lang="ts">
	import type { SpriteIndex } from '$lib/ffmpeg';
	import type { Marks } from '$lib/marks';
	import type { Player } from '$lib/scrubber/player.svelte';
	import { spriteTile } from '$lib/sprite';
	import { formatClock, formatTimecode } from '$lib/timecode';

	export type Bar = { id: number; in: number; out: number; lane: number };

	let {
		player,
		durationS,
		sprite,
		marks,
		bars,
		selected,
		onselect,
		onmark
	}: {
		player: Player;
		durationS: number;
		sprite: { url: string; index: SpriteIndex } | null;
		marks: Marks;
		bars: Bar[];
		selected: number | null;
		onselect: (id: number) => void;
		onmark: (which: 'in' | 'out', frame: number) => void;
	} = $props();

	const STRIP_H = 64;
	const LANE_H = 9;
	const PREVIEW_H = 90;

	let width = $state(0);
	let hoverX = $state<number | null>(null);
	let drag: 'playhead' | 'in' | 'out' | null = null;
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

	const lanes = $derived(bars.reduce((n, b) => Math.max(n, b.lane + 1), 1));

	const hover = $derived.by(() => {
		if (hoverX === null || width === 0) return null;
		const frame = frameAt(hoverX);
		const half = sprite ? (spriteTile(sprite.index, 0, PREVIEW_H).width + 2) / 2 : 40;
		return {
			x: Math.max(half, Math.min(width - half, hoverX)),
			frame,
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
		const frame = frameAt(Math.max(0, Math.min(width - 0.01, pendingX)));
		if (drag === 'playhead') player.scrubTo(frame);
		else if (drag) onmark(drag, frame);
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
		const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle;
		drag = handle === 'in' || handle === 'out' ? handle : 'playhead';
		el.setPointerCapture(e.pointerId);
		if (drag === 'playhead') player.beginScrub();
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
		if (drag === 'playhead') player.endScrub();
		drag = null;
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

	<div class="strip" style:height="{STRIP_H}px">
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
		{#if marks.in !== null && marks.out !== null}
			<div class="range" style:left="{xOf(marks.in)}px" style:width="{xOf(marks.out) - xOf(marks.in)}px"></div>
		{/if}
		{#if marks.in !== null}
			<div class="handle in" data-handle="in" style:left="{xOf(marks.in)}px" title="In"></div>
		{/if}
		{#if marks.out !== null}
			<div class="handle out" data-handle="out" style:left="{xOf(marks.out)}px" title="Out"></div>
		{/if}
	</div>

	<div class="bars" style:height="{lanes * LANE_H + 4}px">
		{#each bars as b (b.id)}
			<button
				class="bar"
				class:selected={b.id === selected}
				data-clip={b.id}
				aria-label="Clip {b.id}"
				style:left="{xOf(b.in)}px"
				style:width="{Math.max(3, xOf(b.out) - xOf(b.in))}px"
				style:top="{2 + b.lane * LANE_H}px"
			></button>
		{/each}
	</div>

	<div class="playhead" style:transform="translateX({xOf(player.frame)}px)"></div>

	{#if hover}
		<div class="preview" style:transform="translateX({hover.x}px)">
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
	.strip {
		position: relative;
		display: flex;
		overflow: hidden;
		background: var(--sunk);
	}
	.tile {
		flex: none;
		height: 100%;
		background-repeat: no-repeat;
		opacity: 0.85;
	}
	.range {
		position: absolute;
		top: 0;
		bottom: 0;
		background: var(--accent-soft);
		border-top: 2px solid var(--accent);
		border-bottom: 2px solid var(--accent);
		pointer-events: none;
	}
	.handle {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 10px;
		border: 3px solid var(--accent);
		cursor: ew-resize;
	}
	.handle.in { border-right: none; }
	.handle.out { border-left: none; transform: translateX(-100%); }
	.bars {
		position: relative;
		background: var(--surface);
		border-top: 1px solid var(--line);
	}
	.bar {
		position: absolute;
		height: 7px;
		padding: 0;
		border: none;
		border-radius: 2px;
		background: var(--clip);
		opacity: 0.75;
		cursor: pointer;
	}
	.bar:hover { opacity: 1; }
	.bar.selected { opacity: 1; outline: 2px solid var(--ink); outline-offset: 1px; }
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
	.preview span {
		padding: 1px 6px;
		border-radius: 3px;
		background: var(--raised);
		font-size: 11px;
	}
</style>
