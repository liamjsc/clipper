<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { browse } from '$lib/browse.svelte';
	import FootagePanel from '$lib/components/FootagePanel.svelte';
	import ImportZone from '$lib/components/ImportZone.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import { sumFacts } from '$lib/facts';
	import { Importer } from '$lib/import.svelte';
	import { ProxyWatch } from '$lib/jobs.svelte';
	import { count, spreadMoments } from '$lib/library';
	import { firstName } from '$lib/clips';
	import type { PageData } from '../../../routes/$types';

	let { data }: { data: PageData } = $props();

	const importer = new Importer(() => null, () => invalidateAll());
	const videos = $derived(data.sessions.flatMap((s) => s.videos));
	const watch = new ProxyWatch(() => videos);
	const all = $derived(sumFacts(data.sessions.map((s) => s.facts)));
	const tags = $derived(all.actions.reduce((n, a) => n + a.count, 0));

	let settings = $state<HTMLDialogElement>();

	const when = (iso: string) =>
		new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
	const year = (iso: string) => new Date(iso).getFullYear();

	/** Width of the cards' filmstrips, measured on the first card. Frames fill it four across. */
	let stripW = $state(0);
	const FRAMES = 4;
	const frameH = $derived(stripW ? Math.floor(((stripW - (FRAMES - 1) * 2) / FRAMES) * (9 / 16)) : 0);
</script>

<main class="lib-a">
	<header class="head">
		<div>
			<h1>Library</h1>
			<p class="totals">
				<span>{count(data.sessions.length, 'session')}</span>
				<span>{count(videos.length, 'video')}</span>
				<span>{count(all.clips, 'clip')}</span>
				<span>{count(tags, 'tag')}</span>
				<span>{count(all.players.length, 'player')} tagged</span>
			</p>
		</div>
		<button class="quiet" onclick={() => settings?.showModal()}>Footage and library</button>
	</header>

	{#if data.sessions.length === 0}
		<ImportZone
			{importer}
			variant="stage"
			title="No videos yet"
			hint="Drop videos from Finder or a camera’s SD card, or choose them, and clipper copies them into the library so the card is safe to eject. For footage already on this Mac or a drive, add its folder and clipper reads the videos where they are."
			onaddfolder={() => browse('addFolder')}
		/>
	{:else}
		<ImportZone {importer} hint="From Finder or a camera’s SD card. clipper groups them into sessions by when they were recorded, and the card is safe to eject once they’re copied." />
	{/if}

	{#each data.imported.failed as f (f.fileName)}
		<p class="banner">Couldn't read <span class="mono">{f.fileName}</span>: {f.error}</p>
	{/each}

	<ul class="cards">
		{#each data.sessions as s, i (s.id)}
			{@const shown = s.videos.filter((v) => v.sprite)}
			{@const waiting = s.states.queued + s.states.encoding}
			<li>
				<a class="card" href="/sessions/{s.id}" data-session={s.id}>
					{#if i === 0}
						<div class="strip" bind:clientWidth={stripW}>
							{#each spreadMoments(shown, FRAMES) as m, j (j)}<Thumb id={m.video.id} sprite={m.video.sprite} seconds={m.seconds} height={frameH} />{/each}
						</div>
					{:else}
						<div class="strip">
							{#each spreadMoments(shown, FRAMES) as m, j (j)}<Thumb id={m.video.id} sprite={m.video.sprite} seconds={m.seconds} height={frameH} />{/each}
						</div>
					{/if}
					<div class="body">
						<p class="when">{[when(s.startsAt) + (year(s.startsAt) === new Date().getFullYear() ? '' : `, ${year(s.startsAt)}`), s.gym].filter(Boolean).join(' · ')}</p>
						<h2 class="name">{s.name}</h2>
						<p class="counts">
							<span><b class="mono">{s.videos.length}</b> {s.videos.length === 1 ? 'video' : 'videos'}</span>
							<span class="sep">·</span>
							<span><b class="mono clips">{s.facts.clips}</b> {s.facts.clips === 1 ? 'clip' : 'clips'}</span>
							<span class="sep">·</span>
							<span class:due={s.facts.untagged > 0}><b class="mono">{s.facts.untagged}</b> untagged</span>
						</p>
						{#if s.facts.players.length}
							<ul class="players" aria-label="Tagged players">
								{#each s.facts.players.slice(0, 4) as p (p.id)}
									<li class="chip">{firstName(p.label)} <span class="mono">{p.count}</span></li>
								{/each}
								{#if s.facts.players.length > 4}<li class="more faint">+{s.facts.players.length - 4}</li>{/if}
							</ul>
						{:else}
							<p class="players none faint">No players tagged yet</p>
						{/if}
						{#if waiting || s.states.failed || s.states.missing}
							<p class="ready">
								{#if waiting}
									{@const running = s.videos.find((v) => v.state === 'encoding')}
									<span class="soft">{count(waiting, 'video')} getting ready</span>
									{#if running}<span class="bar"><span style:width="{watch.percent(running.id)}%"></span></span>{/if}
								{/if}
								{#if s.states.failed}<span class="err">{s.states.failed} failed</span>{/if}
								{#if s.states.missing}<span class="err">{s.states.missing} missing</span>{/if}
							</p>
						{/if}
					</div>
				</a>
				{#if s.facts.clips}<a class="hl" href="/highlights?session={s.id}" data-highlights={s.id}>Highlights ›</a>{/if}
			</li>
		{/each}
	</ul>

	<dialog class="settings" bind:this={settings} onclick={(e) => e.target === settings && settings?.close()}>
		<header>
			<h2>Footage and library</h2>
			<button class="btn small" onclick={() => settings?.close()}>Done</button>
		</header>
		<p class="soft">
			Footage folders are read where they are and never changed. Videos you drop on the Library are copied into the
			library’s <span class="mono">raw</span> folder.
		</p>
		<FootagePanel view={data} />
	</dialog>
</main>

<style>
	.lib-a {
		max-width: 1320px;
		margin: 0 auto;
		padding: 28px 24px 64px;
		display: grid;
		gap: 20px;
	}
	.head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; }
	h1 { font-size: 22px; }
	.totals { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 4px; color: var(--ink-soft); font-size: 13px; }
	.quiet {
		border: none;
		background: none;
		padding: 4px 0;
		color: var(--ink-soft);
		font-size: 13px;
		cursor: pointer;
		text-decoration: underline;
		text-decoration-color: var(--line-strong);
		text-underline-offset: 4px;
	}
	.quiet:hover { color: var(--ink); text-decoration-color: var(--ink-faint); }

	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
		gap: 18px;
	}
	.cards > li { position: relative; }
	.hl {
		position: absolute;
		top: 8px;
		right: 8px;
		padding: 2px 10px;
		border: 1px solid var(--line-strong);
		border-radius: 12px;
		background: rgb(11 12 14 / 75%);
		font-size: 12px;
		color: var(--ink);
		text-decoration: none;
	}
	.hl:hover { color: var(--accent); border-color: var(--accent); }
	.card {
		display: flex;
		flex-direction: column;
		height: 100%;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--surface);
		overflow: hidden;
		text-decoration: none;
		transition: border-color 0.12s, transform 0.12s;
	}
	.card:hover { border-color: var(--line-strong); transform: translateY(-1px); }
	.card:hover .name { color: var(--accent); }
	.card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
	.strip {
		display: flex;
		gap: 2px;
		min-height: 40px;
		background: var(--sunk);
		border-bottom: 1px solid var(--line);
	}
	.body { display: grid; gap: 8px; padding: 14px 16px 16px; }
	.when {
		font-size: 11px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--ink-soft);
	}
	.name {
		font-family: 'DIN Condensed', 'Avenir Next Condensed', 'Arial Narrow', sans-serif;
		font-weight: 700;
		font-size: 30px;
		line-height: 1;
		letter-spacing: 0.01em;
		text-transform: uppercase;
		transition: color 0.12s;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.counts { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-size: 13px; color: var(--ink-soft); }
	.counts b { font-size: 16px; font-weight: 700; color: var(--ink); }
	.counts b.clips { color: var(--clip); }
	.counts .due b { color: var(--accent); }
	.sep { color: var(--ink-faint); }
	.players { display: flex; flex-wrap: wrap; gap: 6px; min-height: 22px; }
	.players .chip { height: 22px; padding: 0 8px; font-size: 12px; }
	.players .chip .mono { color: var(--ink-faint); font-size: 11px; }
	.players .more { font-size: 12px; line-height: 22px; }
	.players.none { font-size: 12px; line-height: 22px; }
	.ready { display: flex; align-items: center; gap: 10px; font-size: 12px; }
	.bar { width: 90px; height: 5px; border-radius: 3px; background: var(--sunk); overflow: hidden; }
	.bar span { display: block; height: 100%; background: var(--accent); }
	.err { color: var(--danger); }

	.settings {
		width: min(760px, calc(100vw - 32px));
		padding: 18px 20px 20px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--ink);
	}
	.settings::backdrop { background: rgb(0 0 0 / 60%); }
	.settings[open] { display: grid; gap: 12px; }
	.settings header { display: flex; justify-content: space-between; align-items: center; }
	.settings h2 { font-size: 16px; }
	.settings > p { font-size: 13px; }
</style>
