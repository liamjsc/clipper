<script lang="ts">
	import { cropLabel, cropSummary, fitRect, sameRect, ZOOM_START, zoomReadout, zoomRect, type Crop, type CropEnd, type Rect, type Size } from '$lib/crop';
	import { framingClipboard } from '$lib/framing.svelte';
	import { presetOf, ZOOM_PRESETS, zoomDefault, type ZoomDefaults, type ZoomPreset } from '$lib/zoomDefaults';

	/**
	 * A line's or a clip's framing: Full frame or Zoom, Hold or Move, which end the stage frames,
	 * the presets, and Copy and Paste framing. `onset` gets each change, which the page records as
	 * one undo step. `onedit` picks the end the stage frames (null shows the result), and the page
	 * seeks its player there. With several lines selected it offers Paste framing alone. `collapsible`
	 * folds it to one row, the framing in a few words with Zoom and the presets, until it is opened or
	 * while an end is framed. A preset the video has a rect saved for snaps to it, and Set as this
	 * video's N× saves the framed rect through `onsave`.
	 */
	let {
		crop,
		source,
		defaults,
		onsave,
		editing,
		onedit,
		onset,
		editable = true,
		collapsible = false,
		heading = '',
		note = '',
		count = 1,
		onpaste,
		onapplyall
	}: {
		crop: Crop | null;
		source: Size;
		/** The video's saved rect for each preset. */
		defaults: ZoomDefaults | null;
		/** Saves the framed rect as the video's rect for a preset, or clears the preset with null. */
		onsave: (zoom: ZoomPreset, rect: Rect | null) => void;
		editing: CropEnd | null;
		onedit: (end: CropEnd | null) => void;
		onset: (label: string, crop: Crop | null) => void;
		editable?: boolean;
		collapsible?: boolean;
		/** What is framed, after the eyebrow: "2 · Clip 1". */
		heading?: string;
		/** Said in place of the hint while no end is being framed, such as where the framing applies. */
		note?: string;
		/** How many lines are selected, on a timeline. */
		count?: number;
		/** Puts a pasted framing on every selected line. Without it, Paste sets this one's framing through `onset`. */
		onpaste?: (crop: Crop | null) => void;
		/** Puts this framing on every line of the timeline. */
		onapplyall?: () => void;
	} = $props();

	const copied = $derived(framingClipboard.copied);

	let open = $state(false);
	const expanded = $derived(!collapsible || open || editing !== null);

	/** Folding while an end is framed shows the result. */
	function toggle() {
		open = !expanded;
		if (!open && editing) onedit(null);
	}

	/** The end the presets and the readout are about: the one being framed, or the start. */
	const end = $derived<CropEnd>(editing === 'end' && crop?.end ? 'end' : 'start');
	const rect = $derived(crop ? (end === 'end' && crop.end ? crop.end : crop.start) : null);
	const readout = $derived(rect ? zoomReadout(rect, source) : null);
	/** The preset the framed rect is at, which Set saves it under, and the video's rect for that preset. */
	const level = $derived(rect ? presetOf(rect) : null);
	const levelSaved = $derived(level ? zoomDefault(defaults, level) : null);

	function set(label: string, next: Crop | null, edit: CropEnd | null) {
		onset(label, next);
		onedit(edit);
	}

	/** Puts `r` on the end the presets are about, or zooms a full-frame line to a hold. */
	function apply(label: string, r: Rect) {
		set(label, crop ? { ...crop, [end]: r } : { start: r, end: null }, editing);
	}

	/** A preset's rect: the video's saved one, else the framed rect at that zoom around its center, else centered. */
	const presetRect = (z: ZoomPreset) => zoomDefault(defaults, z) ?? (rect ? zoomRect(rect, z) : fitRect(z, 0.5, 0.5));

	/** Frames the start of the framing, zooming a full-frame one in first, to the video's 1.5× when it has one. */
	const zoom = () => (crop ? onedit('start') : set('zoom in', { start: zoomDefault(defaults, ZOOM_START) ?? fitRect(ZOOM_START, 0.5, 0.5), end: null }, 'start'));

	function paste(next: Crop | null) {
		if (onpaste) onpaste(next);
		else onset('paste the framing', next);
		onedit(null);
	}

	const copy = () => (framingClipboard.copied = { crop });
	const keep = (e: MouseEvent) => e.preventDefault();
</script>

{#snippet presets()}
	{#each ZOOM_PRESETS as z (z)}
		{@const saved = zoomDefault(defaults, z) !== null}
		<button
			class="btn small"
			class:saved
			title={saved ? `${z}× · saved for this video` : undefined}
			onmousedown={keep}
			onclick={() => apply(`zoom to ${z}×`, presetRect(z))}
			data-preset={z}
			data-saved={saved || undefined}>{z}×</button
		>
	{/each}
{/snippet}

<div class="framing" data-framing={crop ? (crop.end ? 'move' : 'hold') : 'full'} data-open={expanded}>
	{#if collapsible}
		<div class="fold">
			<button class="toggle" aria-expanded={expanded} onmousedown={keep} onclick={toggle} data-framing-toggle>
				<svg class="caret" class:shut={!expanded} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"
					><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg
				>
				<span class="which"><span class="soft">Framing</span> · {cropSummary(crop)}</span>
			</button>
			{#if !expanded && editable}
				<span class="zooms">
					<button class="btn small" onmousedown={keep} onclick={zoom} data-mode="zoom">Zoom</button>
					{@render presets()}
				</span>
			{/if}
		</div>
	{:else}
		<h2 class="head"><span class="eyebrow">Framing</span> <span class="which">{count > 1 ? `${count} lines selected` : heading}</span></h2>
	{/if}
	{#if expanded && count > 1}
		{#if editable}
			<div class="row">
				<button class="btn small" disabled={!copied} onmousedown={keep} onclick={() => copied && paste(copied.crop)} data-paste>Paste framing</button>
			</div>
		{/if}
		<p class="faint hint">
			{copied ? `Paste puts ${cropLabel(copied.crop)} on all ${count} lines.` : 'Copy a line’s framing, then paste it here.'} Select one line to change its framing.
		</p>
	{:else if expanded && editable}
		<div class="row">
			<div class="seg" role="group" aria-label="Framing">
				<button class:on={!crop} onmousedown={keep} onclick={() => crop && set('show the full frame', null, null)} data-mode="full">Full frame</button>
				<button class:on={!!crop} onmousedown={keep} onclick={zoom} data-mode="zoom">Zoom</button>
			</div>
			{@render presets()}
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
			{#if level && rect}
				<div class="row" data-zoom-default={level}>
					{#if levelSaved && sameRect(levelSaved, rect)}
						<span class="soft" data-default-saved>Saved as this video’s {level}×</span>
					{:else}
						<button class="btn small" onmousedown={keep} onclick={() => onsave(level, rect)} data-set-default>Set as this video’s {level}×</button>
					{/if}
					{#if levelSaved}
						<button class="btn small quiet" title="The {level}× preset keeps the framing’s center again" onmousedown={keep} onclick={() => onsave(level, null)} data-clear-default
							>Clear</button
						>
					{/if}
				</div>
			{/if}
		{/if}
		<div class="row">
			<button class="btn small" onmousedown={keep} onclick={copy} data-copy-framing>Copy framing</button>
			<button class="btn small" disabled={!copied} title={copied ? `Paste ${cropLabel(copied.crop)}` : 'Copy a framing first'} onmousedown={keep} onclick={() => copied && paste(copied.crop)} data-paste>Paste framing</button>
			{#if onapplyall}<button class="btn small" onmousedown={keep} onclick={onapplyall} data-apply-all>Apply to all lines</button>{/if}
		</div>
		{#if copied}<p class="faint" data-copied>Copied: {cropLabel(copied.crop)}</p>{/if}
		<p class="faint hint">
			{editing
				? 'Drag the frame to move it, a corner to resize it. Scroll or press + and − to zoom, double-click to center. Play or Done shows the result.'
				: note ||
					(crop ? 'The player shows the result. Adjust frames it again.' : 'Zoom in on part of the frame, such as the scoreboard. The highlight stays 1080p.')}
		</p>
	{:else if expanded}
		<p data-read-only><b>{cropLabel(crop)}</b></p>
		<div class="row"><button class="btn small" onmousedown={keep} onclick={copy} data-copy-framing>Copy framing</button></div>
	{/if}
</div>

<style>
	.framing { display: grid; gap: 8px; align-content: start; font-size: 12px; }
	.head { display: flex; align-items: baseline; gap: 8px; margin: 0; font-size: 13px; font-weight: 600; }
	.eyebrow { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-faint); }
	.which { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	/* One line however long the summary: it shortens, and the buttons keep their size. */
	.fold { display: flex; align-items: center; gap: 6px; min-height: 24px; }
	.toggle { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 0; border: none; background: none; color: var(--ink); cursor: pointer; font-size: 12px; }
	.toggle:hover .soft { color: var(--ink); }
	.caret { flex: none; color: var(--ink-soft); transition: transform 0.15s; }
	.caret.shut { transform: rotate(-90deg); }
	.soft { color: var(--ink-soft); }
	.zooms { display: flex; flex: none; gap: 4px; margin-left: auto; }
	.zooms .btn { padding: 0 6px; }
	.row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
	.seg { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); justify-self: start; }
	.seg button { height: 24px; padding: 0 10px; border: none; border-radius: 4px; background: none; color: var(--ink-soft); cursor: pointer; font-size: 12px; }
	.seg button:hover { color: var(--ink); }
	.seg button.on { background: var(--raised); color: var(--ink); }
	/* A preset the video has a rect saved for. The dot sits in the corner, so the button keeps its size. */
	.btn.saved { position: relative; }
	.btn.saved::after { content: ''; position: absolute; top: 2px; right: 2px; width: 4px; height: 4px; border-radius: 50%; background: var(--ok); }
	.btn.quiet { border-color: transparent; background: none; color: var(--ink-soft); }
	.btn.quiet:hover { color: var(--ink); }
	.readout { color: var(--ink-soft); }
	.readout.soft { color: var(--accent); }
	.hint { line-height: 1.45; }
</style>
