<script lang="ts">
	import LibraryA from '$lib/directions/a/Library.svelte';
	import { direction } from '$lib/ui.svelte';

	let { data } = $props();
</script>

<svelte:head><title>Library · clipper</title></svelte:head>

{#if direction() === 'a'}
	<LibraryA {data} />
{:else}
	<LibraryA {data} />
{/if}
