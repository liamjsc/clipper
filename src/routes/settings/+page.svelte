<script lang="ts">
	import { browse } from '$lib/browse.svelte';
	import { formatBytes } from '$lib/format';

	let { data } = $props();

	function reveal(folder: string) {
		fetch('/api/reveal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ folder }) });
	}
</script>

<svelte:head><title>Settings · clipper</title></svelte:head>

<main class="page">
	<h1>Settings</h1>

	<section class="block">
		<h2>Library</h2>
		<p class="soft">clipper keeps everything it makes, and the videos you import, in one folder.</p>
		<div class="path-row">
			<span class="mono path" data-testid="library-path">{data.root}</span>
			<button class="btn small" onclick={() => reveal('root')}>Reveal in Finder</button>
			<button class="btn small" onclick={() => browse('useLibrary')}>Change</button>
		</div>
		{#if data.pinned}<p class="faint note">Set by <code>CLIPPER_LIBRARY</code>, so a change here lasts until clipper restarts.</p>{/if}
		<p class="space"><b class="mono">{formatBytes(data.freeBytes)}</b> free of {formatBytes(data.diskBytes)} on this disk</p>
	</section>

	<section class="block raw" data-testid="raw">
		<h2>Your videos</h2>
		<div class="path-row">
			<span class="mono path big">{data.raw}</span>
			<button class="btn small" onclick={() => reveal('raw')}>Reveal in Finder</button>
		</div>
		<ul class="rules">
			<li>Importing copies each video into this folder, so a camera’s card is safe to eject once it’s in.</li>
			<li>clipper reads the videos from here every time, so this folder must keep them.</li>
			<li>If you move or rename a video here outside clipper, it shows as missing until the file is back where it was.</li>
			<li>Deleting a video in clipper moves its file to the Trash.</li>
			<li>To back up everything, back up the whole library folder, <span class="mono">{data.root}</span>.</li>
		</ul>
	</section>

	<section class="block" data-testid="music">
		<h2>Music</h2>
		<div class="path-row">
			<span class="mono path">{data.music.path}</span>
			<button class="btn small" onclick={() => reveal('music')}>Reveal in Finder</button>
		</div>
		<p class="soft">Songs for reels. Any .mp3, .m4a, .wav, or .aac file in this folder is a choice on the Highlights page, where <b>Add a song</b> copies one in. {data.music.songs === 1 ? '1 song' : `${data.music.songs} songs`} here now.</p>
	</section>

	<section class="block">
		<h2>What clipper makes</h2>
		<ul class="folders">
			{#each data.folders as f (f.key)}
				<li data-folder={f.key}>
					<span class="mono path">{f.path}</span>
					<span class="soft what">{f.what}</span>
					<button class="btn small" onclick={() => reveal(f.key)}>Reveal in Finder</button>
				</li>
			{/each}
			<li>
				<span class="mono path">{data.database}</span>
				<span class="soft what">Sessions, clips, tags, and players.</span>
			</li>
		</ul>
	</section>
</main>

<style>
	.page { max-width: 900px; margin: 0 auto; padding: 24px 16px 64px; display: grid; gap: 18px; }
	h1 { font-size: 24px; }
	h2 { font-size: 15px; }
	.block { display: grid; gap: 10px; padding: 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
	.raw { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 6%, var(--surface)); }
	.path-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
	.path { overflow-wrap: anywhere; }
	.path.big { font-size: 17px; color: var(--ink); }
	.path-row .path { flex: 1; min-width: 0; }
	.note { font-size: 12px; }
	.space { font-size: 13px; color: var(--ink-soft); }
	.space b { color: var(--ink); }
	.rules { display: grid; gap: 6px; padding-left: 18px; list-style: disc; font-size: 14px; }
	.folders { display: grid; border-top: 1px solid var(--line); }
	.folders li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 10px 0; border-bottom: 1px solid var(--line); align-items: center; }
	.folders .path { font-size: 13px; }
	.folders .what { grid-column: 1; font-size: 12px; }
	.folders .btn { grid-row: 1 / span 2; grid-column: 2; }
</style>
