<script lang="ts">
	import type { ClipCard } from '$lib/clipFilter';
	import { cropBadge } from '$lib/crop';
	import { OFFLINE_HINT } from '$lib/facts';
	import { Player } from '$lib/scrubber/player.svelte';
	import { shortDate, videoUrl } from '$lib/sessions';
	import { fluidTile } from '$lib/sprite';
	import { frameCount, toFrame } from '$lib/timecode';

	let { clip, playing, onplay }: { clip: ClipCard; playing: boolean; onplay: () => void } = $props();

	/** How far across the thumbnail the pointer is, 0 to 1, while it hovers. */
	let hover = $state<number | null>(null);
	let video = $state<HTMLVideoElement>();

	const tile = $derived(clip.sprite && fluidTile(clip.sprite, clip.inS + (hover ?? 0) * (clip.outS - clip.inS)));
	const actions = $derived([...new Set(clip.tags.map((t) => t.actionLabel))]);
	const length = $derived(`${(clip.outS - clip.inS).toFixed(1)} s`);

	$effect(() => {
		if (!video) return;
		const player = new Player(clip.fps, frameCount(clip.sourceDurationS, clip.fps));
		const detach = player.attach(video);
		player.loopRange(toFrame(clip.inS, clip.fps), toFrame(clip.outS, clip.fps));
		return () => {
			player.endLoop();
			detach();
		};
	});

	function point(e: PointerEvent & { currentTarget: HTMLElement }) {
		const box = e.currentTarget.getBoundingClientRect();
		hover = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
	}
</script>

<article class="card" class:playing class:offline={clip.state === 'offline'} data-card={clip.id}>
	<button
		class="thumb"
		onclick={() => clip.playable && onplay()}
		onpointermove={point}
		onpointerleave={() => (hover = null)}
		aria-label="{playing ? 'Stop' : 'Play'} {clip.name}"
		aria-disabled={!clip.playable}
		data-thumb
	>
		{#if playing}
			<!-- svelte-ignore a11y_media_has_caption -->
			<video bind:this={video} src="/media/proxy/{clip.sourceId}#t={clip.inS}" playsinline></video>
		{:else if tile}
			<span
				class="tile"
				style:aspect-ratio={tile.aspect}
				style:background-image="url(/media/thumbs/{clip.sourceId})"
				style:background-size={tile.size}
				style:background-position={tile.position}
			></span>
			<span class="play" aria-hidden="true">▶</span>
			{#if hover !== null}<span class="scrub" style:left="{hover * 100}%"></span>{/if}
		{:else}
			<span class="state faint">{clip.state}</span>
		{/if}
		{#if clip.crop}<span class="zoom mono" title="Zoomed in highlights" data-zoom>{cropBadge(clip.crop)}</span>{/if}
	</button>
	<div class="body">
		<p class="title"><span class="n mono">{clip.n}</span> <span class="name" title={clip.title}>{clip.title}</span></p>
		<p class="actions">
			{#each actions as a (a)}<span class="chip">{a}</span>{:else}<span class="faint">Untagged</span>{/each}
		</p>
		<p class="meta faint mono">
			{shortDate(clip.sessionDate)} · <a class="file-link" href={videoUrl(clip.fileName, clip.id)}>{clip.fileName}</a> · {length}
		</p>
		{#if clip.state === 'offline'}<p class="offline-note" title={OFFLINE_HINT} data-offline>original offline</p>{/if}
	</div>
</article>

<style>
	.card { display: grid; align-content: start; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); overflow: hidden; }
	.card.playing { border-color: var(--clip); }
	.card.offline:not(.playing) { opacity: 0.45; }
	.card:has(.thumb:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
	.thumb {
		position: relative;
		display: grid;
		place-items: center;
		width: 100%;
		aspect-ratio: 16 / 9;
		padding: 0;
		border: none;
		background: var(--sunk);
		overflow: hidden;
		cursor: pointer;
	}
	.thumb:focus-visible { outline: none; }
	.thumb[aria-disabled='true'] { cursor: default; }
	.tile { display: block; height: 100%; background-repeat: no-repeat; }
	video { width: 100%; height: 100%; object-fit: contain; background: black; }
	.play {
		position: absolute;
		left: 10px;
		bottom: 10px;
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: rgb(0 0 0 / 55%);
		color: white;
		font-size: 11px;
		opacity: 0;
		transition: opacity 0.12s;
	}
	.thumb:hover .play, .thumb:focus-visible .play { opacity: 1; }
	.scrub { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--accent); pointer-events: none; }
	.state { font-size: 12px; }
	.zoom { position: absolute; top: 8px; right: 8px; padding: 0 5px; border-radius: 3px; background: var(--accent); color: var(--accent-ink); font-size: 11px; font-weight: 700; line-height: 16px; pointer-events: none; }
	.body { display: grid; gap: 6px; padding: 10px 12px 12px; min-width: 0; }
	.title { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
	.n { color: var(--clip); font-size: 12px; }
	.name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.actions { display: flex; flex-wrap: wrap; gap: 4px; min-height: 20px; font-size: 12px; }
	.meta { font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.offline-note { font-size: 11px; color: var(--ink-soft); }
</style>
