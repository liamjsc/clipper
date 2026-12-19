<script lang="ts">
	import { cropBadge, fitRect, ZOOM_START, zoomReadout, zoomRect, type Crop, type CropEnd, type Rect, type Size } from '$lib/crop';

	/**
	 * A line's or a clip's framing: Full frame or Zoom, Hold or Move, which end the stage frames,
	 * and the presets. `onset` gets each change, which the page records as one undo step. `onedit`
	 * picks the end the stage frames (null shows the result), and the page seeks its player there.
	 */
	let {
		crop,
		source,
		editing,
		onedit,
		onset,
		editable = true,
		heading = '',
		note = ''
	}: {
		crop: Crop | null;
		source: Size;
		editing: CropEnd | null;
		onedit: (end: CropEnd | null) => void;
		onset: (label: string, crop: Crop | null) => void;
		editable?: boolean;
		/** What is framed, after the eyebrow: "2 · Clip 1". */
		heading?: string;
		/** Said after the hint, such as where the framing applies. */
		note?: string;
	} = $props();

	const PRESETS = [1.5, 2, 3];

	/** The end the presets and the readout are about: the one being framed, or the start. */
	const end = $derived<CropEnd>(editing === 'end' && crop?.end ? 'end' : 'start');
	const rect = $derived(crop ? (end === 'end' && crop.end ? crop.end : crop.start) : null);
	const readout = $derived(rect ? zoomReadout(rect, source) : null);

	function set(label: string, next: Crop | null, edit: CropEnd | null) {
		onset(label, next);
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
	{#if editable}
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
		<p class="faint hint">
			{editing
				? 'Drag the frame to move it, a corner to resize it. Scroll or press + and − to zoom, double-click to center. Play or Done shows the result.'
				: crop
					? 'The player shows the result. Adjust frames it again.'
					: 'Zoom in on part of the frame, such as the scoreboard. The reel stays 1080p.'}
			{note}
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
