<script lang="ts">
	import { applyAction, deserialize, enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import FolderBrowser from '$lib/components/FolderBrowser.svelte';
	import ImportZone from '$lib/components/ImportZone.svelte';
	import { Importer } from '$lib/import.svelte';
	import type { Missing, ProxyStatus } from '$lib/domain';
	import { formatBytes, formatFps, formatRecorded, formatWhen } from '$lib/format';
	import { chapterGroups } from '$lib/sources';
	import { spriteTile } from '$lib/sprite';
	import { formatClock } from '$lib/timecode';

	let { data, form } = $props();

	/** The folder browser for each action that takes a path from it. */
	const BROWSE = {
		useLibrary: {
			mode: 'folder',
			title: 'Choose the library folder',
			hint: 'clipper keeps its database, proxies, and exports here. Your footage can live anywhere.'
		},
		addFolder: {
			mode: 'folder',
			title: 'Add a footage folder',
			hint: 'clipper reads the videos at the top level of this folder, in place, and never changes them.'
		},
		addFile: {
			mode: 'file',
			title: 'Add a video file',
			hint: 'clipper reads the file where it is and never changes it.'
		}
	} as const;
	let browsing = $state<keyof typeof BROWSE | null>(null);

	const importer = new Importer(() => null, () => invalidateAll());

	/** Runs one of this page's form actions from script, like `use:enhance`. Throws the action's error message. */
	async function act(action: string, fields: Record<string, string>) {
		const body = new FormData();
		for (const [key, value] of Object.entries(fields)) body.set(key, value);
		const res = await fetch(`?/${action}`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
		const result = deserialize(await res.text());
		if (result.type === 'failure') throw new Error(String(result.data?.error ?? 'That didn’t work.'));
		if (result.type === 'error') throw new Error(result.error?.message ?? 'That didn’t work.');
		await invalidateAll();
		await applyAction(result);
	}

	const footageEmpty = $derived(data.footage.folders.length === 0 && data.footage.files.length === 0);

	const submit = (e: Event) => (e.currentTarget as HTMLElement).closest('form')?.requestSubmit();

	type Jobs = { running: { kind: string; id: number; fraction: number } | null; sources: { id: number; proxyStatus: string }[] };
	let jobs = $state<Jobs | null>(null);

	const busy = $derived(
		data.sessions.some((s) => s.videos.some((v) => v.state === 'queued' || v.state === 'encoding'))
	);

	$effect(() => {
		if (!busy) return;
		const timer = setInterval(async () => {
			const next: Jobs = await fetch('/api/jobs').then((r) => r.json());
			jobs = next;
			const shown = new Map(data.sessions.flatMap((s) => s.videos.map((v) => [v.id, v.proxyStatus])));
			if (next.sources.some((s) => shown.get(s.id) !== s.proxyStatus)) await invalidateAll();
		}, 1000);
		return () => clearInterval(timer);
	});

	const percent = (id: number) =>
		jobs?.running?.kind === 'proxy' && jobs.running.id === id ? Math.floor(jobs.running.fraction * 100) : 0;

	/** What a file's row shows at its right end. Only an `open` row links to the editor. */
	const ROW_KIND = { ready: 'open', running: 'encoding', failed: 'failed', pending: 'queued' } as const;
	const rowKind = (s: { missing: Missing | null; proxyStatus: ProxyStatus }) => (s.missing ? 'missing' : ROW_KIND[s.proxyStatus]);

	const THUMB_H = 54;
</script>

<main class="library">
	<div class="head">
		<div>
			<h1>Library</h1>
			<p class="where">
				<span class="mono soft">{data.library.root}</span>
				<button class="btn small" onclick={() => (browsing = 'useLibrary')}>Change</button>
			</p>
			{#if data.library.pinned}
				<p class="faint note">Set by <code>CLIPPER_LIBRARY</code>, so a change here lasts until clipper restarts.</p>
			{/if}
		</div>
	</div>

	{#if data.sessions.length}<ImportZone {importer} />{/if}

	<section class="footage">
		<header>
			<h2>Footage</h2>
			<span class="soft">Read in place, never changed.</span>
			<span class="spacer"></span>
			<button class="btn small" onclick={() => (browsing = 'addFolder')}>Add folder</button>
			<button class="btn small" onclick={() => (browsing = 'addFile')}>Add file</button>
			<form method="POST" action="?/rescan" use:enhance>
				<button class="btn small">Rescan</button>
			</form>
		</header>
		<ul>
			{#each data.footage.folders as f (f.id)}
				<li data-folder={f.id}>
					<span class="kind faint">Folder</span>
					<span class="mono path">{f.path}</span>
					<span class="soft count">{f.files} {f.files === 1 ? 'file' : 'files'}</span>
					{#if !f.found}<span class="missing">not found</span>{/if}
					<form method="POST" action="?/removeFolder" use:enhance>
						<input type="hidden" name="folderId" value={f.id} />
						<button class="btn small">Remove</button>
					</form>
				</li>
			{/each}
			{#each data.footage.files as file (file.id)}
				<li data-file={file.id}>
					<span class="kind faint">File</span>
					<span class="mono path">{file.path}</span>
					{#if file.missing}<span class="missing">missing</span>{/if}
					<form method="POST" action="?/removeFile" use:enhance>
						<input type="hidden" name="sourceId" value={file.id} />
						<button class="btn small">Remove</button>
					</form>
				</li>
			{/each}
			{#if footageEmpty}
				<li class="faint">No footage yet. Add a folder of a game's files, or a single file.</li>
			{/if}
		</ul>
	</section>

	{#if !data.tools.ffmpeg || !data.tools.ffprobe}
		<p class="banner">
			{!data.tools.ffprobe ? 'ffprobe' : 'ffmpeg'} was not found on your PATH. Install it with
			<code>brew install ffmpeg</code>, or set <code>FFMPEG</code> and <code>FFPROBE</code> to
			their paths, then restart clipper.
		</p>
	{/if}

	{#if browsing}
		{@const action = browsing}
		<FolderBrowser
			{...BROWSE[action]}
			onchoose={async (path) => {
				await act(action, { path });
				browsing = null;
			}}
			onclose={() => (browsing = null)}
		/>
	{/if}

	{#if form?.error}<p class="banner">{form.error}</p>{/if}
	{#if form?.notice}<p class="notice">{form.notice}</p>{/if}

	{#each data.imported.failed as f (f.fileName)}
		<p class="banner">Couldn't read <span class="mono">{f.fileName}</span>: {f.error}</p>
	{/each}

	{#if data.sessions.length === 0}
		<ImportZone
			{importer}
			variant="stage"
			title="No videos yet"
			hint="Drop videos from Finder or a camera’s SD card, or choose them, and clipper copies them into the library so the card is safe to eject. For footage already on this Mac or a drive, add its folder and clipper reads the videos where they are."
			onaddfolder={() => (browsing = 'addFolder')}
		/>
	{/if}

	{#each data.sessions as session (session.id)}
		<section class="game">
			<header>
				<span class="date">{formatWhen(session.startsAt)}</span>
				<form method="POST" action="?/renameSession" use:enhance class="rename">
					<input type="hidden" name="sessionId" value={session.id} />
					<input class="field name" name="name" value={session.name} aria-label="Session name" onchange={submit} />
				</form>
				<span class="soft" data-facts>
					{session.videos.length} {session.videos.length === 1 ? 'video' : 'videos'} · {session.facts.clips}
					{session.facts.clips === 1 ? 'clip' : 'clips'} · {session.facts.untagged} untagged
				</span>
				<a class="btn" href="/sessions/{session.id}">Open session</a>
			</header>

			{#each chapterGroups(session.videos) as group (group.key)}
				<div class="group">
					<p class="group-head soft">
						Recording <span class="mono">{group.key}</span> · {group.chapters.length}
						{group.chapters.length === 1 ? 'chapter' : 'chapters'} · {formatClock(group.durationS)}
						· {formatRecorded(group.chapters[0].recordedAt)}
					</p>
					<ul class="files">
						{#each group.chapters as s (s.id)}
							{@const row = rowKind(s)}
							<li class="file {row}" data-source={s.id}>
								<span class="thumb">
									{#if s.sprite}
										{@const tile = spriteTile(s.sprite, 0, THUMB_H)}
										<span
											style:width="{tile.width}px"
											style:height="{tile.height}px"
											style:background-image="url(/media/thumbs/{s.id})"
											style:background-size={tile.size}
										></span>
									{/if}
								</span>
								<span class="text">
									{#if row === 'open'}
										<a class="filename mono" href="/sessions/{session.id}/sources/{s.id}">{s.fileName}</a>
									{:else}
										<span class="filename mono">{s.fileName}</span>
									{/if}
									<span class="facts mono soft">
										{s.facts.clips} {s.facts.clips === 1 ? 'clip' : 'clips'} · Chapter {s.chapterIndex} · {formatClock(s.durationS)} · {s.width}×{s.height} · {formatFps(s.fps)} fps
										· {s.codec} · {formatBytes(s.sizeBytes)}
									</span>
								</span>
								<span class="status">
									{#if row === 'open'}
										<span class="cue">Open ›</span>
									{:else if row === 'encoding'}
										<span class="bar"><span style:width="{percent(s.id)}%"></span></span>
										<span class="mono">{percent(s.id)}%</span>
									{:else if row === 'failed'}
										<form method="POST" action="?/retryProxy" use:enhance>
											<input type="hidden" name="sourceId" value={s.id} />
											<span class="failed" title={s.error}>failed</span>
											<button class="btn small">Retry</button>
										</form>
									{:else if row === 'missing'}
										<span
											class="missing"
											title={s.missing === 'removed' ? 'Its folder or file was removed from Footage. Add it back to use it.' : `Not found at ${s.path}`}
											>missing</span
										>
									{:else}
										<span class="faint">queued</span>
									{/if}
								</span>
								<form method="POST" action="?/moveSource" use:enhance class="move">
									<input type="hidden" name="sourceId" value={s.id} />
									<label class="faint">
										Session
										<select class="field" name="sessionId" value={String(session.id)} onchange={submit} aria-label="Move to session">
											{#each data.sessions as g (g.id)}
												<option value={String(g.id)}>{g.name}</option>
											{/each}
											<option value="new">New session</option>
										</select>
									</label>
								</form>
							</li>
						{/each}
					</ul>
				</div>
			{/each}
		</section>
	{/each}
</main>

<style>
	.library {
		max-width: 1100px;
		margin: 0 auto;
		padding: 24px 16px 64px;
		display: grid;
		gap: 16px;
	}
	.head { display: flex; justify-content: space-between; align-items: end; }
	h1 { font-size: 20px; }
	.where { display: flex; align-items: center; gap: 10px; margin-top: 2px; }
	.note { font-size: 12px; margin-top: 4px; }
	.footage {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
	}
	.footage header {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
	}
	.footage h2 { font-size: 14px; margin-right: 4px; }
	.footage header .soft { font-size: 12px; }
	.spacer { flex: 1; }
	.footage ul { padding: 4px 12px; }
	.footage li { display: flex; align-items: center; gap: 10px; min-height: 36px; font-size: 13px; }
	.footage li + li { border-top: 1px solid var(--line); }
	.kind { width: 40px; font-size: 12px; }
	.path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.count { font-size: 12px; white-space: nowrap; }
	.footage li form { margin-left: auto; }
	.notice { padding: 10px 14px; border: 1px solid var(--line-strong); border-radius: var(--radius); background: var(--raised); }
	.empty { padding: 40px; text-align: center; border: 1px dashed var(--line-strong); border-radius: var(--radius); }
	.game {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
		overflow: hidden;
	}
	.game header {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 12px;
		border-bottom: 1px solid var(--line);
	}
	.date { color: var(--accent); }
	.rename { flex: 1; }
	.name { width: 100%; max-width: 360px; background: transparent; border-color: transparent; font-weight: 600; }
	.name:hover { border-color: var(--line-strong); }
	.group { padding: 8px 12px 12px; }
	.group-head { font-size: 12px; padding: 4px 0 6px; }
	.files { display: grid; gap: 6px; }
	.file {
		position: relative;
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 6px 10px 6px 6px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
	}
	.file.open:has(.filename:hover) {
		background: var(--raised);
		border-color: var(--line-strong);
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.file:has(.filename:focus-visible) { outline: 2px solid var(--accent); outline-offset: 1px; }
	.thumb {
		flex: none;
		display: grid;
		place-items: center;
		width: 96px;
		height: 54px;
		border-radius: 4px;
		background: var(--sunk);
		overflow: hidden;
	}
	.thumb span { display: block; background-repeat: no-repeat; }
	.file:not(.open) .thumb span { opacity: 0.5; }
	.text { flex: 1; min-width: 0; display: grid; gap: 2px; }
	.filename { font-size: 13px; text-decoration: none; outline: none; }
	.file:not(.open) .filename { color: var(--ink-soft); }
	.filename::after { content: ''; position: absolute; inset: 0; }
	.facts { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.status { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 120px; font-size: 12px; }
	.status form { display: flex; gap: 6px; align-items: center; }
	.cue { color: var(--ink-soft); font-size: 13px; }
	.file.open:has(.filename:hover) .cue { color: var(--accent); }
	/* The link's ::after covers the whole row. Positioned after it, the form sits on top and takes its own clicks. */
	.move { position: relative; flex: none; }
	.move label { display: flex; align-items: center; gap: 8px; font-size: 12px; }
	.move select { width: 160px; height: 26px; color: var(--ink); font-size: 12px; }
	.missing { color: var(--danger); font-size: 12px; white-space: nowrap; }
	.bar {
		display: inline-block;
		width: 80px;
		height: 6px;
		border-radius: 3px;
		background: var(--sunk);
		overflow: hidden;
	}
	.bar span { display: block; height: 100%; background: var(--accent); transition: width 0.9s linear; }
	.failed { color: var(--danger); }
</style>
