<script lang="ts">
	import { fitRect, moveRect, resizeRect, ZOOM_STEP, zoomOf, zoomReadout, zoomRect, zoomStep, type Corner, type Rect, type Size } from '$lib/crop';

	/**
	 * The rect being framed, drawn over the full frame with the rest darkened. Dragging inside moves
	 * it, a corner resizes it, the wheel zooms it in 0.1× steps, and a double-click centers it on
	 * that point. `onchange` gets each rect as it changes, `live` while a drag or a burst of scrolls
	 * goes on, and once more with `live` false when it ends.
	 */
	let { rect, source, onchange }: { rect: Rect; source: Size; onchange: (rect: Rect, live: boolean) => void } = $props();

	const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];
	/** Wheel travel, in pixels, for one 0.1× step. A mouse notch is about 100, a trackpad sends many small ones. */
	const WHEEL_STEP = 40;
	/** A burst of scrolls ends this long after the last one. */
	const WHEEL_END_MS = 250;

	type Drag = { kind: 'none' } | { kind: 'move'; x0: number; y0: number; from: Rect; moved: boolean } | { kind: 'resize'; corner: Corner; from: Rect; moved: boolean };

	let box = $state<HTMLElement>();
	let drag = $state.raw<Drag>({ kind: 'none' });
	let wheel = 0;
	let wheelTimer: ReturnType<typeof setTimeout> | undefined;

	const readout = $derived(zoomReadout(rect, source));

	/** The pointer as fractions of the frame. */
	function at(e: MouseEvent) {
		const b = box!.getBoundingClientRect();
		return { fx: (e.clientX - b.left) / b.width, fy: (e.clientY - b.top) / b.height };
	}

	function down(e: PointerEvent) {
		if (e.button !== 0 || !box) return;
		e.stopPropagation();
		const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-corner]');
		const { fx, fy } = at(e);
		const inside = fx >= rect.x && fx <= rect.x + rect.w && fy >= rect.y && fy <= rect.y + rect.h;
		if (handle) drag = { kind: 'resize', corner: handle.dataset.corner as Corner, from: rect, moved: false };
		else if (inside) drag = { kind: 'move', x0: fx, y0: fy, from: rect, moved: false };
		else return;
		box.setPointerCapture(e.pointerId);
		e.preventDefault();
	}

	function move(e: PointerEvent) {
		const d = drag;
		if (d.kind === 'none') return;
		const { fx, fy } = at(e);
		drag = { ...d, moved: true };
		onchange(d.kind === 'move' ? moveRect(d.from, fx - d.x0, fy - d.y0) : resizeRect(d.from, d.corner, fx, fy), true);
	}

	function up() {
		const moved = drag.kind !== 'none' && drag.moved;
		drag = { kind: 'none' };
		if (moved) onchange(rect, false);
	}

	function scroll(e: WheelEvent) {
		e.preventDefault();
		wheel += e.deltaY;
		const steps = Math.trunc(wheel / WHEEL_STEP);
		if (steps === 0) return;
		wheel -= steps * WHEEL_STEP;
		onchange(zoomRect(rect, zoomStep(rect) - steps * ZOOM_STEP), true);
		clearTimeout(wheelTimer);
		wheelTimer = setTimeout(() => onchange(rect, false), WHEEL_END_MS);
	}

	function center(e: MouseEvent) {
		e.stopPropagation();
		const { fx, fy } = at(e);
		onchange(fitRect(zoomOf(rect), fx, fy), false);
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div
	class="overlay"
	bind:this={box}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	onwheel={scroll}
	ondblclick={center}
	onclick={(e) => e.stopPropagation()}
	data-crop-overlay
>
	<div class="rect" style:left="{rect.x * 100}%" style:top="{rect.y * 100}%" style:width="{rect.w * 100}%" style:height="{rect.h * 100}%" data-crop-rect>
		{#each CORNERS as c (c)}<span class="handle {c}" data-corner={c}></span>{/each}
		<span class="readout mono" class:soft={readout.soft} data-crop-readout>{readout.text}{readout.soft ? ' · soft' : ''}</span>
	</div>
</div>

<style>
	.overlay { position: absolute; inset: 0; overflow: hidden; cursor: crosshair; touch-action: none; user-select: none; }
	.rect { position: absolute; box-shadow: 0 0 0 100vmax rgb(0 0 0 / 58%); outline: 2px solid var(--accent); cursor: move; }
	.handle { position: absolute; width: 14px; height: 14px; border: 2px solid var(--accent); background: var(--bg); border-radius: 3px; }
	.handle.nw { left: -3px; top: -3px; cursor: nwse-resize; }
	.handle.ne { right: -3px; top: -3px; cursor: nesw-resize; }
	.handle.sw { left: -3px; bottom: -3px; cursor: nesw-resize; }
	.handle.se { right: -3px; bottom: -3px; cursor: nwse-resize; }
	.readout { position: absolute; left: 16px; top: 6px; padding: 2px 6px; border-radius: 4px; background: rgb(0 0 0 / 70%); color: var(--ink); font-size: 11px; pointer-events: none; }
	.readout.soft { color: var(--accent); }
</style>
