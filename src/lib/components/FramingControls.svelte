<script lang="ts">
	import { cropBadge, fitRect, ZOOM_START, zoomReadout, zoomRect, type Crop, type CropEnd, type Rect, type Size } from '$lib/crop';
	import type { DraftLines } from '$lib/draft.svelte';
	import type { Line } from '$lib/timeline';

	/**
	 * The selected line's framing: Full frame or Zoom, Hold or Move, which end the stage frames,
	 * the presets, and the Scoreboard rect. Each change is one undo step on the draft. `onedit`
	 * picks the end the stage frames (null shows the result), and the page seeks the player there.
	 */
	let {
		draft,
		line,
		heading,
		source,
		editing,
		onedit,
		scoreboard,
		onsavescoreboard
	}: {
		draft: DraftLines;
		line: Line;
		/** Which line this is: "2 · Clip 1". */
		heading: string;
		source: Size;
		editing: CropEnd | null;
		onedit: (end: CropEnd | null) => void;
		scoreboard: Rect | null;
		/** Null when there is no settings file to keep it in. */
		onsavescoreboard: ((rect: Rect) => void) | null;
	} = $props();

	const PRESETS = [1.5, 2, 3];

	const crop = $derived(line.crop);
	/** The end the presets and the readout are about: the one being framed, or the start. */
	const end = $derived<CropEnd>(editing === 'end' && crop?.end ? 'end' : 'start');
	const rect = $derived(crop ? (end === 'end' && crop.end ? crop.end : crop.start) : null);
	const readout = $derived(rect ? zoomReadout(rect, source) : null);

	function set(label: string, next: Crop | null, edit: CropEnd | null) {
		draft.set(label, draft.lines.map((l) => (l.clipId === line.clipId ? { ...l, crop: next } : l)));
		onedit(edit);
	}

	/** Puts `r` on the end the presets are about, or zooms a full-frame line to a hold. */
	function apply(label: string, r: Rect) {
		set(label, crop ? { ...crop, [end]: r } : { start: r, end: null }, editing);
	}

	const keep = (e: MouseEvent) => e.preventDefault();
</script>

<div class="framing" data-framing={crop ? (crop.end ? 'move' : 'hold') : 'full'}>
	<h2 class="head"><span class="eyebrow">Framing</span> <span class="which">{heading}</span></h2>
	{#if draft.editable}
		<div class="seg" role="group" aria-label="Framing">
			<button class:on={!crop} onmousedown={keep} onclick={() => crop && set('show the full frame', null, null)} data-mode="full">Full frame</button>
			<button class:on={!!crop} onmousedown={keep} onclick={() => (crop ? onedit('start') : set('zoom in', { start: fitRect(ZOOM_START, 0.5, 0.5), end: null }, 'start'))} data-mode="zoom">Zoom</button>
		</div>
		{#if crop}
			<div class="row">
				<div class="seg" role="group" aria-label="Hold or move">
					<button class:on={!crop.end} onmousedown={keep} onclick={() => crop.end && set('hold the framing', { start: crop.start, end: null }, editing && 'start')} data-hold>Hold</button>
					<button class:on={!!crop.end} onmousedown={keep} onclick={() => (crop.end ? onedit('end') : set('move the framing', { start: crop.start, end: crop.start }, 'end'))} data-move>Move</button>
				</div>
				{#if crop.end}
					<div class="seg" role="group" aria-label="End being framed">
						<button class:on={editing === 'start'} onmousedown={keep} onclick={() => onedit('start')} data-edit="start">Start</button>
						<button class:on={editing === 'end'} onmousedown={keep} onclick={() => onedit('end')} data-edit="end">End</button>
					</div>
				{:else if !editing}
					<button class="btn small" onmousedown={keep} onclick={() => onedit('start')} data-adjust>Adjust</button>
				{/if}
				{#if editing}<button class="btn small" onmousedown={keep} onclick={() => onedit(null)} data-done>Done</button>{/if}
			</div>
			{#if crop.end}
				<div class="row">
					<button class="btn small" onmousedown={keep} onclick={() => set('copy the start to the end', { start: crop.start, end: crop.start }, editing)} data-copy-start>Copy start to end</button>
					<button class="btn small" onmousedown={keep} onclick={() => crop.end && set('swap the start and end', { start: crop.end, end: crop.start }, editing)} data-swap>Swap</button>
				</div>
			{/if}
			{#if readout}
				<p class="readout mono" class:soft={readout.soft} data-readout>
					{crop.end ? `${end === 'end' ? 'End' : 'Start'} ` : ''}{readout.text}{readout.soft ? ' · soft' : ''}
				</p>
			{/if}
		{/if}
		<div class="row">
			{#each PRESETS as z (z)}
				<button class="btn small" onmousedown={keep} onclick={() => apply(`zoom to ${z}×`, rect ? zoomRect(rect, z) : fitRect(z, 0.5, 0.5))} data-preset={z}>{z}×</button>
			{/each}
		</div>
		<div class="row">
			<button
				class="btn small"
				disabled={!scoreboard}
				title={scoreboard ? 'Frame the scoreboard where it was saved' : 'Frame the scoreboard once, then Save as scoreboard'}
				onmousedown={keep}
				onclick={() => scoreboard && apply('frame the scoreboard', scoreboard)}
				data-scoreboard>Scoreboard</button
			>
			<button
				class="btn small"
				disabled={!rect || !onsavescoreboard}
				title={onsavescoreboard ? 'Remember this framing as the Scoreboard preset for this library' : 'There is no settings file to keep it in'}
				onmousedown={keep}
				onclick={() => rect && onsavescoreboard?.(rect)}
				data-save-scoreboard>Save as scoreboard</button
			>
		</div>
		<p class="faint hint">
			{editing
				? 'Drag the frame to move it, a corner to resize it. Scroll or press + and − to zoom, double-click to center. Play or Done shows the result.'
				: crop
					? 'The player shows the result. Adjust frames it again.'
					: 'Zoom in on part of the frame, such as the scoreboard. The reel stays 1080p.'}
		</p>
	{:else}
		<p data-read-only><b>{crop ? `Zoom ${cropBadge(crop)}${crop.end ? '' : ', held'}` : 'Full frame'}</b></p>
	{/if}
</div>

<style>
	.framing { display: grid; gap: 10px; align-content: start; font-size: 12px; }
	.head { display: flex; align-items: baseline; gap: 8px; margin: 0; font-size: 13px; font-weight: 600; }
	.eyebrow { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-faint); }
	.which { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
	.seg { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); justify-self: start; }
	.seg button { height: 24px; padding: 0 10px; border: none; border-radius: 4px; background: none; color: var(--ink-soft); cursor: pointer; font-size: 12px; }
	.seg button:hover { color: var(--ink); }
	.seg button.on { background: var(--raised); color: var(--ink); }
	.readout { color: var(--ink-soft); }
	.readout.soft { color: var(--accent); }
	.hint { line-height: 1.45; }
</style>
