<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatBytes, formatFps, formatGameDate, formatRecorded } from '$lib/format';
	import { formatClock } from '$lib/timecode';

	let { data } = $props();

	const submit = (e: Event) => (e.currentTarget as HTMLElement).closest('form')?.requestSubmit();
</script>

<main class="library">
	<div class="head">
		<div>
			<h1>Library</h1>
			<p class="soft mono">{data.library}</p>
		</div>
		<form method="POST" action="?/rescan" use:enhance>
			<button class="btn">Rescan raw/</button>
		</form>
	</div>

	{#if !data.tools.ffmpeg || !data.tools.ffprobe}
		<p class="banner">
			{!data.tools.ffprobe ? 'ffprobe' : 'ffmpeg'} was not found on your PATH. Install it with
			<code>brew install ffmpeg</code>, or set <code>FFMPEG</code> and <code>FFPROBE</code> to
			their paths, then restart clipper.
		</p>
	{/if}

	{#each data.imported.failed as f (f.fileName)}
		<p class="banner">Couldn't read <span class="mono">{f.fileName}</span>: {f.error}</p>
	{/each}

	{#if data.games.length === 0}
		<div class="empty">
			<p>No footage yet.</p>
			<p class="soft">Copy a game's GoPro files into <span class="mono">{data.library}/raw</span>, then press Rescan.</p>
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
										{#if s.missing}<span class="missing">missing</span>{/if}
									</td>
									<td class="mono">{s.chapterIndex}</td>
									<td class="mono">{formatClock(s.durationS)}</td>
									<td class="mono soft">{s.width}×{s.height} · {formatFps(s.fps)} fps · {s.codec}</td>
									<td class="mono soft">{formatBytes(s.sizeBytes)}</td>
									<td class="mono">{s.proxyStatus}</td>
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
	.missing { margin-left: 6px; color: var(--danger); font-size: 11px; }
</style>
