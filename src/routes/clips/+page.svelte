<script lang="ts">
	import { page } from '$app/state';
	import { filterClips, readClipQuery, sortClipsBy } from '$lib/clipFilter';
	import { formatLength } from '$lib/format';
	import { count } from '$lib/library';

	let { data } = $props();

	const read = $derived(readClipQuery(page.url.searchParams));
	const shown = $derived(sortClipsBy(filterClips(data.clips, read.query), read.sort));
	const totalS = $derived(shown.reduce((t, c) => t + c.outS - c.inS, 0));
</script>

<svelte:head><title>Clips · clipper</title></svelte:head>

<main class="page">
	<h1>Clips</h1>
	<p class="total" data-total><b class="mono">{count(shown.length, 'clip')}</b> · <b class="mono">{formatLength(totalS)}</b></p>
</main>

<style>
	.page { max-width: 1320px; margin: 0 auto; padding: 20px 16px 64px; display: grid; gap: 18px; }
	h1 { font-size: 24px; font-weight: 700; }
	.total { font-size: 15px; color: var(--ink-soft); }
	.total b { color: var(--ink); }
</style>
