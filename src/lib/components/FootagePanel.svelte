<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { browse } from '$lib/browse.svelte';
	import type { FootageView } from '$lib/server/footage';

	/** The library folder and the footage clipper reads in place: folders, single files, and Rescan. */
	let { view, variant = 'full' }: { view: FootageView; variant?: 'full' | 'rail' } = $props();

	const empty = $derived(view.footage.folders.length === 0 && view.footage.files.length === 0);
	const form = $derived(page.form as { error?: string; notice?: string } | null);
	const short = (path: string) => (variant === 'rail' ? path.replace(/^\/Users\/[^/]+/, '~') : path);
</script>

<section class="footage {variant}" data-testid="footage">
	<div class="where">
		<span class="label">Library</span>
		<span class="mono path" title={view.library.root}>{short(view.library.root)}</span>
		<button class="btn small" onclick={() => browse('useLibrary')}>Change</button>
	</div>
	{#if view.library.pinned && variant === 'full'}
		<p class="faint note">Set by <code>CLIPPER_LIBRARY</code>, so a change here lasts until clipper restarts.</p>
	{/if}

	<header>
		<h2>Footage</h2>
		{#if variant === 'full'}<span class="soft">Read in place, never changed.</span>{/if}
		<span class="spacer"></span>
		<button class="btn small" onclick={() => browse('addFolder')}>Add folder</button>
		<button class="btn small" onclick={() => browse('addFile')}>Add file</button>
		<form method="POST" action="/?/rescan" use:enhance>
			<button class="btn small">Rescan</button>
		</form>
	</header>
	<ul>
		{#each view.footage.folders as f (f.id)}
			<li data-folder={f.id}>
				<span class="kind faint">Folder</span>
				<span class="mono path" title={f.path}>{short(f.path)}</span>
				<span class="soft count">{f.files} {f.files === 1 ? 'file' : 'files'}</span>
				{#if !f.found}<span class="missing">not found</span>{/if}
				<form method="POST" action="/?/removeFolder" use:enhance>
					<input type="hidden" name="folderId" value={f.id} />
					<button class="btn small">Remove</button>
				</form>
			</li>
		{/each}
		{#each view.footage.files as file (file.id)}
			<li data-file={file.id}>
				<span class="kind faint">File</span>
				<span class="mono path" title={file.path}>{short(file.path)}</span>
				{#if file.missing}<span class="missing">missing</span>{/if}
				<form method="POST" action="/?/removeFile" use:enhance>
					<input type="hidden" name="sourceId" value={file.id} />
					<button class="btn small">Remove</button>
				</form>
			</li>
		{/each}
		{#if empty}
			<li class="faint">No footage folders. Add one to read its videos in place.</li>
		{/if}
	</ul>

	{#if !view.tools.ffmpeg || !view.tools.ffprobe}
		<p class="banner">
			{!view.tools.ffprobe ? 'ffprobe' : 'ffmpeg'} was not found on your PATH. Install it with
			<code>brew install ffmpeg</code>, or set <code>FFMPEG</code> and <code>FFPROBE</code> to their paths, then restart clipper.
		</p>
	{/if}
	{#if form?.error}<p class="banner">{form.error}</p>{/if}
	{#if form?.notice}<p class="notice">{form.notice}</p>{/if}
</section>

<style>
	.footage { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; font-size: 13px; }
	.where { display: flex; align-items: center; gap: 10px; min-width: 0; }
	.label { color: var(--ink-faint); font-size: 12px; }
	.note { font-size: 12px; }
	header { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
	h2 { font-size: 14px; }
	header .soft { font-size: 12px; }
	.spacer { flex: 1; }
	ul { border-top: 1px solid var(--line); }
	li { display: flex; align-items: center; gap: 10px; min-height: 34px; border-bottom: 1px solid var(--line); }
	li form { margin-left: auto; }
	.kind { width: 40px; font-size: 12px; flex: none; }
	.path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
	.count { font-size: 12px; white-space: nowrap; }
	.missing { color: var(--danger); font-size: 12px; white-space: nowrap; }
	.notice { padding: 8px 12px; border: 1px solid var(--line-strong); border-radius: var(--radius); background: var(--raised); }
	.rail { font-size: 12px; gap: 6px; }
	.rail header { flex-wrap: wrap; gap: 6px; }
	.rail h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--ink-soft); width: 100%; }
	.rail .spacer { display: none; }
	.rail .kind { display: none; }
	.rail li { min-height: 30px; gap: 6px; }
	.rail .count { color: var(--ink-faint); }
</style>
