<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import type { ExportState } from '$lib/domain';
	import { formatGameDate } from '$lib/format';
	import { tagLabel } from '$lib/tags';
	import { formatClock, formatTimecode, toFrame } from '$lib/timecode';

	let { data, form } = $props();

	const sourceOf = (id: number) => data.sources.find((s) => s.id === id)!;
	const team = (id: number | null) => data.teams.find((t) => t.id === id)?.name;
	const gym = $derived(data.gyms.find((g) => g.id === data.game.gymId)?.name);

	let exact = $state(false);
	let picked = $state<number[]>([]);
	let live = $state(new Map<number, ExportState>());
	let progress = $state<{ id: number; fraction: number } | null>(null);
	const exported = $derived(new Map(data.exports.map((e) => [e.clipId, e])));
	const fileName = (path: string) => path.split('/').at(-1);
	const busy = $derived([...live.values()].some((s) => s.status === 'queued' || s.status === 'running'));

	async function poll() {
		const jobs = await fetch('/api/jobs').then((r) => r.json());
		const next = new Map<number, ExportState>(jobs.exports);
		const finished = [...next].some(([id, s]) => s.status === 'done' && live.get(id)?.status !== 'done');
		live = next;
		progress = jobs.running?.kind === 'export' ? { id: jobs.running.id, fraction: jobs.running.fraction } : null;
		if (finished) await invalidateAll();
	}

	$effect(() => {
		void poll();
	});

	$effect(() => {
		if (!busy) return;
		const timer = setInterval(poll, 1000);
		return () => clearInterval(timer);
	});

	async function startExport(clipIds?: number[]) {
		await fetch('/api/exports', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ gameId: data.game.id, clipIds, mode: exact ? 'encode' : 'copy' })
		});
		picked = [];
		await poll();
	}

	function reveal(exportId: number) {
		fetch('/api/reveal', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ exportId })
		});
	}

	function status(clipId: number): string {
		const s = live.get(clipId);
		if (s?.status === 'running') return progress?.id === clipId ? `${Math.floor(progress.fraction * 100)}%` : 'exporting';
		if (s?.status === 'queued') return 'queued';
		if (s?.status === 'failed') return 'failed';
		return '';
	}
</script>

<svelte:head><title>{data.game.name} · clipper</title></svelte:head>

<main class="page">
	<header>
		<p class="date">{formatGameDate(data.game.date)}{gym ? ` · ${gym}` : ''}</p>
		<h1>{data.game.name}</h1>
		{#if data.game.teamAId || data.game.teamBId}
			<p class="soft">{team(data.game.teamAId) ?? '?'} vs {team(data.game.teamBId) ?? '?'}</p>
		{/if}
	</header>

	<form method="POST" action="?/save" use:enhance={() => async ({ update }) => update({ reset: false })} class="details">
		<label>Name <input class="field" name="name" value={data.game.name} required /></label>
		<label>Date <input class="field" type="date" name="date" value={data.game.date} required /></label>
		<label>
			Team A
			<select class="field" name="teamAId" value={data.game.teamAId ? String(data.game.teamAId) : ''}>
				<option value="">none</option>
				{#each data.teams as t (t.id)}<option value={String(t.id)}>{t.name}</option>{/each}
			</select>
		</label>
		<label>
			Team B
			<select class="field" name="teamBId" value={data.game.teamBId ? String(data.game.teamBId) : ''}>
				<option value="">none</option>
				{#each data.teams as t (t.id)}<option value={String(t.id)}>{t.name}</option>{/each}
			</select>
		</label>
		<label>
			Gym
			<select class="field" name="gymId" value={data.game.gymId ? String(data.game.gymId) : ''}>
				<option value="">none</option>
				{#each data.gyms as g (g.id)}<option value={String(g.id)}>{g.name}</option>{/each}
			</select>
		</label>
		<label class="notes">Notes <textarea class="field" name="notes" rows="2">{data.game.notes ?? ''}</textarea></label>
		<div class="actions">
			<button class="btn primary">Save game</button>
			<a class="soft" href="/players">Add teams and gyms</a>
			{#if form?.error}<span class="err">{form.error}</span>{:else if form?.saved}<span class="ok">Saved</span>{/if}
		</div>
	</form>

	<section>
		<h2>Footage</h2>
		<ul class="sources">
			{#each data.sources as s (s.id)}
				<li>
					<a href="/games/{data.game.id}/sources/{s.id}" class="mono">{s.fileName}</a>
					<span class="faint">recording {s.chapterGroup} · chapter {s.chapterIndex} · {formatClock(s.durationS)}</span>
					{#if s.proxyStatus !== 'ready'}<span class="faint">proxy {s.proxyStatus}</span>{/if}
				</li>
			{/each}
		</ul>
	</section>

	<section>
		<div class="clips-head">
			<h2>Clips <span class="faint">{data.clips.length}</span></h2>
			<span class="spacer"></span>
			<label class="toggle" title="Re-encode for frame-accurate cuts. Copy is fast but may start up to a keyframe early.">
				<input type="checkbox" bind:checked={exact} /> Exact
			</label>
			<button class="btn" disabled={picked.length === 0} onclick={() => startExport(picked)}>Export selected ({picked.length})</button>
			<button class="btn primary" disabled={data.clips.length === 0} onclick={() => startExport()}>Export all</button>
		</div>
		<p class="faint folder mono">{data.folder}</p>
		<ol class="clips">
			{#each data.clips as clip, i (clip.id)}
				{@const s = sourceOf(clip.sourceId)}
				{@const done = exported.get(clip.id)}
				{@const state = live.get(clip.id)}
				<li data-clip-row={clip.id}>
					<input type="checkbox" bind:group={picked} value={clip.id} aria-label="Select clip {i + 1}" />
					<span class="n mono">{i + 1}</span>
					<a class="mono" href="/games/{data.game.id}/sources/{s.id}?clip={clip.id}">
						{s.fileName} {formatTimecode(toFrame(clip.inS, s.fps), s.fps)} → {formatTimecode(toFrame(clip.outS, s.fps), s.fps)}
					</a>
					<span class="faint">{(clip.outS - clip.inS).toFixed(1)}s</span>
					<span class="chips">
						{#each clip.tags as tag (tag.id)}
							<span class="chip" class:score={tag.action === 'score'}>{tagLabel(tag)}</span>
						{/each}
					</span>
					<span class="spacer"></span>
					<span class="export" data-export-status={state?.status ?? (done ? 'done' : '')}>
						{#if state && state.status !== 'done'}
							<span class:err={state.status === 'failed'} title={state.error}>{status(clip.id)}</span>
						{:else if done}
							<span class="ok" title={done.path}>✓ {done.mode === 'copy' ? 'copy' : 'exact'}</span>
							<span class="faint mono file">{fileName(done.path)}</span>
							<button class="btn small" onclick={() => reveal(done.id)}>Reveal in Finder</button>
						{/if}
					</span>
				</li>
			{:else}
				<li class="soft">No clips yet. Open a file above to mark some.</li>
			{/each}
		</ol>
	</section>
</main>

<style>
	.page { max-width: 1000px; margin: 0 auto; padding: 24px 16px 64px; display: grid; gap: 24px; }
	.date { color: var(--accent); font-size: 13px; }
	h1 { font-size: 22px; }
	h2 { font-size: 16px; margin-bottom: 8px; }
	.details {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 10px;
		padding: 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
	}
	label { display: grid; gap: 4px; font-size: 12px; color: var(--ink-soft); }
	label .field { color: var(--ink); font-size: 14px; }
	.notes { grid-column: 1 / -1; }
	.actions { grid-column: 1 / -1; display: flex; gap: 12px; align-items: center; }
	.ok { color: var(--ok); }
	.err { color: var(--danger); }
	.sources, .clips { display: grid; gap: 6px; }
	.sources li, .clips li { display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap; }
	.clips li { padding: 6px 8px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--surface); }
	.n { color: var(--clip); min-width: 20px; }
	.clips-head { display: flex; align-items: center; gap: 10px; }
	.clips-head h2 { margin: 0; }
	.spacer { flex: 1; }
	.toggle { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink); cursor: pointer; }
	.folder { font-size: 12px; margin: 4px 0 8px; }
	.export { display: flex; align-items: center; gap: 8px; font-size: 12px; }
	.file { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.chips { display: flex; gap: 4px; flex-wrap: wrap; }
	a { text-decoration: none; }
	a:hover { text-decoration: underline; }
</style>
