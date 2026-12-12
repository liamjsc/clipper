<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatGameDate } from '$lib/format';
	import { tagLabel } from '$lib/tags';
	import { formatClock, formatTimecode, toFrame } from '$lib/timecode';

	let { data, form } = $props();

	const sourceOf = (id: number) => data.sources.find((s) => s.id === id)!;
	const team = (id: number | null) => data.teams.find((t) => t.id === id)?.name;
	const gym = $derived(data.gyms.find((g) => g.id === data.game.gymId)?.name);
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
		<h2>Clips <span class="faint">{data.clips.length}</span></h2>
		<ol class="clips">
			{#each data.clips as clip, i (clip.id)}
				{@const s = sourceOf(clip.sourceId)}
				<li data-clip-row={clip.id}>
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
	.chips { display: flex; gap: 4px; flex-wrap: wrap; }
	a { text-decoration: none; }
	a:hover { text-decoration: underline; }
</style>
