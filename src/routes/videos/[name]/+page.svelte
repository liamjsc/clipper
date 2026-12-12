<script lang="ts">
	import Editor from './Editor.svelte';

	let { data } = $props();
</script>

<svelte:head><title>{data.source.fileName} · clipper</title></svelte:head>

{#key data.source.id}
	<Editor {data} />
{/key}
