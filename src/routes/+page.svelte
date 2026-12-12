<script lang="ts">
	import { applyAction, deserialize, enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import FolderBrowser from '$lib/components/FolderBrowser.svelte';
	import { formatBytes, formatFps, formatGameDate, formatRecorded } from '$lib/format';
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
		data.games.some((g) =>
			g.groups.some((gr) => gr.chapters.some((c) => (c.proxyStatus === 'pending' && !c.missing) || c.proxyStatus === 'running'))
		)
	);

	$effect(() => {
		if (!busy) return;
		const timer = setInterval(async () => {
			const next: Jobs = await fetch('/api/jobs').then((r) => r.json());
			jobs = next;
			const shown = new Map(data.games.flatMap((g) => g.groups.flatMap((gr) => gr.chapters.map((c) => [c.id, c.proxyStatus]))));
			if (next.sources.some((s) => shown.get(s.id) !== s.proxyStatus)) await invalidateAll();
		}, 1000);
		return () => clearInterval(timer);
	});

	const percent = (id: number) =>
		jobs?.running?.kind === 'proxy' && jobs.running.id === id ? Math.floor(jobs.running.fraction * 100) : 0;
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

	{#if data.games.length === 0}
		<div class="empty">
			<p>No games yet.</p>
			<p class="soft">Add a footage folder or file above. clipper groups files recorded within 3 hours into one game.</p>
		</div>
	{/if}

	{#each data.games as game (game.id)}
		<section class="game">
			<header>
				<span class="date">{formatGameDate(game.date)}</span>
				<form method="POST" action="?/renameGame" use:enhance class="rename">
					<input type="hidden" name="gameId" value={game.id} />
					<input class="field name" name="name" value={game.name} aria-label="Game name" onchange={submit} />
				</form>
				<a class="btn" href="/games/{game.id}">Open game</a>
			</header>

			{#each game.groups as group (group.key)}
				<div class="group">
					<p class="group-head soft">
						Recording <span class="mono">{group.key}</span> · {group.chapters.length}
						{group.chapters.length === 1 ? 'chapter' : 'chapters'} · {formatClock(group.durationS)}
						· {formatRecorded(group.chapters[0].recordedAt)}
					</p>
					<table>
						<thead>
							<tr>
								<th>File</th>
								<th>Chapter</th>
								<th>Duration</th>
								<th>Format</th>
								<th>Size</th>
								<th>Proxy</th>
								<th>Game</th>
							</tr>
						</thead>
						<tbody>
							{#each group.chapters as s (s.id)}
								<tr data-source={s.id}>
									<td class="mono">
										{s.fileName}
										{#if s.missing}
											<span
												class="missing"
												title={s.missing === 'removed' ? 'Its folder or file was removed from Footage. Add it back to use it.' : `Not found at ${s.path}`}
												>missing</span
											>
										{/if}
									</td>
									<td class="mono">{s.chapterIndex}</td>
									<td class="mono">{formatClock(s.durationS)}</td>
									<td class="mono soft">{s.width}×{s.height} · {formatFps(s.fps)} fps · {s.codec}</td>
									<td class="mono soft">{formatBytes(s.sizeBytes)}</td>
									<td class="mono proxy">
										{#if s.proxyStatus === 'ready'}
											<a class="btn small" href="/games/{game.id}/sources/{s.id}">Open ▸</a>
										{:else if s.proxyStatus === 'running'}
											<span class="bar"><span style:width="{percent(s.id)}%"></span></span>
											<span class="pct">{percent(s.id)}%</span>
										{:else if s.proxyStatus === 'failed'}
											<form method="POST" action="?/retryProxy" use:enhance>
												<input type="hidden" name="sourceId" value={s.id} />
												<span class="failed" title={s.error}>failed</span>
												<button class="btn small">Retry</button>
											</form>
										{:else if s.missing}
											<span class="faint">waiting for the file</span>
										{:else}
											<span class="faint">queued</span>
										{/if}
									</td>
									<td>
										<form method="POST" action="?/moveSource" use:enhance>
											<input type="hidden" name="sourceId" value={s.id} />
											<select class="field" name="gameId" value={String(game.id)} onchange={submit} aria-label="Move to game">
												{#each data.games as g (g.id)}
													<option value={String(g.id)}>{g.name}</option>
												{/each}
												<option value="new">New game</option>
											</select>
										</form>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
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
	table { width: 100%; border-collapse: collapse; }
	th { text-align: left; font-weight: 500; font-size: 12px; color: var(--ink-faint); padding: 4px 8px; }
	td { padding: 6px 8px; border-top: 1px solid var(--line); vertical-align: middle; }
	td select { max-width: 160px; height: 26px; }
	.missing { margin-left: 6px; color: var(--danger); font-size: 11px; white-space: nowrap; }
	.proxy { white-space: nowrap; width: 150px; }
	.proxy form { display: flex; gap: 6px; align-items: center; }
	.bar {
		display: inline-block;
		width: 80px;
		height: 6px;
		border-radius: 3px;
		background: var(--sunk);
		vertical-align: middle;
		overflow: hidden;
	}
	.bar span { display: block; height: 100%; background: var(--accent); transition: width 0.9s linear; }
	.pct { margin-left: 6px; font-size: 12px; }
	.failed { color: var(--danger); }
</style>
