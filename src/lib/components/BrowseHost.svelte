<script lang="ts">
	import { act, BROWSE, browsing, closeBrowser } from '$lib/browse.svelte';
	import FolderBrowser from './FolderBrowser.svelte';
</script>

{#if browsing()}
	{@const action = browsing()!}
	{#key action}
		<FolderBrowser
			{...BROWSE[action]}
			onchoose={async (path) => {
				await act(action, { path });
				closeBrowser();
			}}
			onclose={closeBrowser}
		/>
	{/key}
{/if}
