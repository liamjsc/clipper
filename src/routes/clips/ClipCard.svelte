<script lang="ts">
	import type { ClipCard } from '$lib/clipFilter';
	import { shortDate, videoUrl } from '$lib/sessions';
	import { fluidTile } from '$lib/sprite';

	let { clip }: { clip: ClipCard } = $props();

	const tile = $derived(clip.sprite && fluidTile(clip.sprite, clip.inS));
	const actions = $derived([...new Set(clip.tags.map((t) => t.actionLabel))]);
	const length = $derived(`${(clip.outS - clip.inS).toFixed(1)} s`);
</script>

<article class="card" data-card={clip.id}>
	<div class="thumb">
		{#if tile}
			<span
				class="tile"
				style:aspect-ratio={tile.aspect}
				style:background-image="url(/media/thumbs/{clip.sourceId})"
				style:background-size={tile.size}
				style:background-position={tile.position}
			></span>
		{:else}
			<span class="state faint">{clip.state}</span>
		{/if}
	</div>
	<div class="body">
		<p class="title"><span class="n mono">{clip.n}</span> <span class="name" title={clip.name}>{clip.name}</span></p>
		<p class="actions">
			{#each actions as a (a)}<span class="chip">{a}</span>{:else}<span class="faint">Untagged</span>{/each}
		</p>
		<p class="meta faint mono">
			{shortDate(clip.sessionDate)} · <a class="file-link" href={videoUrl(clip.fileName, clip.id)}>{clip.fileName}</a> · {length}
		</p>
	</div>
</article>

<style>
	.card { display: grid; align-content: start; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); overflow: hidden; }
	.thumb { position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; background: var(--sunk); overflow: hidden; }
	.tile { display: block; height: 100%; background-repeat: no-repeat; }
	.state { font-size: 12px; }
	.body { display: grid; gap: 6px; padding: 10px 12px 12px; min-width: 0; }
	.title { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
	.n { color: var(--clip); font-size: 12px; }
	.name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.actions { display: flex; flex-wrap: wrap; gap: 4px; min-height: 20px; font-size: 12px; }
	.meta { font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
