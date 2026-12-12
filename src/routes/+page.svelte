<script lang="ts">
	import LibraryA from '$lib/directions/a/Library.svelte';
	import LibraryB from '$lib/directions/b/Library.svelte';
	import LibraryC from '$lib/directions/c/Library.svelte';
	import { direction } from '$lib/ui.svelte';

	let { data } = $props();
</script>

<svelte:head><title>Library · clipper</title></svelte:head>

{#if direction() === 'b'}
	<LibraryB {data} />
{:else if direction() === 'c'}
	<LibraryC {data} />
{:else}
	<LibraryA {data} />
{/if}
