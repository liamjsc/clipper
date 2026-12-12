<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { browse } from '$lib/browse.svelte';
	import FootagePanel from '$lib/components/FootagePanel.svelte';
	import ImportZone from '$lib/components/ImportZone.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import { sumFacts } from '$lib/facts';
	import { formatWhen } from '$lib/format';
	import { Importer } from '$lib/import.svelte';
	import { ProxyWatch } from '$lib/jobs.svelte';
	import { clipSpans, count, tallyLine } from '$lib/library';
	import { formatClock } from '$lib/timecode';
	import type { PageData } from '../../../routes/$types';

	let { data }: { data: PageData } = $props();

	const importer = new Importer(() => null, () => invalidateAll());
	const videos = $derived(data.sessions.flatMap((s) => s.videos));
	const watch = new ProxyWatch(() => videos);
	const all = $derived(sumFacts(data.sessions.map((s) => s.facts)));

	/** The session whose header has scrolled past the top of the window, or at the end of the page the last one in view. The rail marks it. */
	let current = $state<number | null>(null);
	$effect(() => {
		const sections = data.sessions.map((s) => document.getElementById(`session-${s.id}`));
		const update = () => {
			const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
			const line = bottom ? window.innerHeight - 40 : 120;
			let at = data.sessions[0]?.id ?? null;
			sections.forEach((el, i) => {
				if (el && el.getBoundingClientRect().top <= line) at = data.sessions[i].id;
			});
			current = at;
		};
		update();
		window.addEventListener('scroll', update, { passive: true });
		return () => window.removeEventListener('scroll', update);
	});

	function jump(id: number) {
		document.getElementById(`session-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
</script>

<div class="lib-b">
	<aside class="rail">
		<div class="rail-in">
		<ImportZone {importer} variant="rail" title="Drop videos to copy them in" hint="From Finder or an SD card. Safe to eject once copied." />
		<FootagePanel view={data} variant="rail" />
		<nav class="index" aria-label="Sessions">
			<h2>Sessions <span class="faint mono">{data.sessions.length}</span></h2>
			<ul>
				{#each data.sessions as s (s.id)}
					<li>
						<button class:on={current === s.id} onclick={() => jump(s.id)} data-jump={s.id}>
							<span class="iname">{s.name}</span>
							<span class="idate mono">{day(s.startsAt)}</span>
							<span class="icount mono">{s.facts.clips}</span>
						</button>
					</li>
				{/each}
			</ul>
			<p class="sum faint">{count(videos.length, 'video')} · {count(all.clips, 'clip')} · {count(all.actions.reduce((n, a) => n + a.count, 0), 'tag')} · {count(all.players.length, 'player')}</p>
		</nav>
		</div>
	</aside>

	<main class="feed">
		{#each data.imported.failed as f (f.fileName)}
			<p class="banner">Couldn't read <span class="mono">{f.fileName}</span>: {f.error}</p>
		{/each}

		{#if data.sessions.length === 0}
			<ImportZone
				{importer}
				variant="stage"
				title="No videos yet"
				hint="Drop videos from Finder or a camera’s SD card, or choose them, and clipper copies them into the library so the card is safe to eject. For footage already on this Mac or a drive, add its folder and clipper reads the videos where they are."
				onaddfolder={() => browse('addFolder')}
			/>
		{/if}

		{#each data.sessions as s (s.id)}
			<section class="session" id="session-{s.id}" data-session={s.id}>
				<header>
					<div class="title">
						<h2>{s.name}</h2>
						<a class="more" href="/sessions/{s.id}">Session, export ›</a>
						{#if s.facts.clips}<a class="more" href="/highlights?session={s.id}" data-highlights={s.id}>Highlights ›</a>{/if}
					</div>
					<p class="meta">
						<span class="mono">{formatWhen(s.startsAt)}</span>
						{#if s.gym}<span>{s.gym}</span>{/if}
						<span>{count(s.videos.length, 'video')}</span>
						<span class="mono">{formatClock(s.durationS)}</span>
						<span><b class="green">{s.facts.clips}</b> {s.facts.clips === 1 ? 'clip' : 'clips'}</span>
						{#if s.facts.untagged}<span class="due">{s.facts.untagged} untagged</span>{/if}
					</p>
				</header>

				<ul class="videos">
					{#each s.videos as v (v.id)}
						<li class="card {v.state}" data-source={v.id}>
							<Thumb id={v.id} sprite={v.sprite} height={117} dim={v.state !== 'ready'} />
							<div class="text">
								<div class="line1">
									{#if v.state === 'ready'}
										<a class="fname mono" href="/sessions/{s.id}/sources/{v.id}">{v.fileName}</a>
									{:else}
										<span class="fname mono">{v.fileName}</span>
									{/if}
									<span class="dur mono">{formatClock(v.durationS)}</span>
									<span class="badge" class:zero={v.facts.clips === 0}>{count(v.facts.clips, 'clip')}</span>
									<span class="spacer"></span>
									{#if v.state === 'ready'}
										<span class="cue">Open ›</span>
									{:else if v.state === 'encoding'}
										<span class="soft state">Making proxy {watch.percent(v.id)}%</span>
									{:else if v.state === 'queued'}
										<span class="faint state">Queued for a proxy</span>
									{:else if v.state === 'failed'}
										<span class="err state" title={v.error}>Proxy failed</span>
									{:else}
										<span class="err state" title={v.path}>File missing</span>
									{/if}
								</div>
								<p class="tally">
									{#if v.facts.clips === 0}
										<span class="faint">No clips yet</span>
									{:else}
										{tallyLine(v.facts) || `${count(v.facts.clips, 'clip')}, none tagged with a player`}
									{/if}
								</p>
								<div class="map" aria-label="Where the clips are in {v.fileName}">
									{#each clipSpans(v, v.clips) as c, k (c.id)}
										<a
											class="tick"
											class:tagged={c.tagged}
											href="/sessions/{s.id}/sources/{v.id}?clip={c.id}"
											title="{v.clips[k].name} · {formatClock(v.clips[k].inS)}"
											style:left="{c.left * 100}%"
											style:width="max(3px, {c.width * 100}%)"
										></a>
									{/each}
								</div>
							</div>
						</li>
					{/each}
				</ul>
			</section>
		{/each}
	</main>
</div>

<style>
	.lib-b {
		display: grid;
		grid-template-columns: 300px minmax(0, 1fr);
		min-height: calc(100vh - 44px);
	}
	.rail { border-right: 1px solid var(--line); background: var(--surface); }
	.rail-in {
		position: sticky;
		top: 0;
		max-height: 100vh;
		overflow-y: auto;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
		padding: 18px 16px 24px;
	}
	.index h2 {
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--ink-soft);
		margin-bottom: 6px;
	}
	.index ul { display: grid; gap: 2px; }
	.index button {
		display: grid;
		grid-template-columns: 1fr auto;
		grid-template-areas: 'name count' 'date count';
		width: 100%;
		padding: 6px 8px;
		border: none;
		border-left: 2px solid transparent;
		border-radius: 0 4px 4px 0;
		background: none;
		text-align: left;
		cursor: pointer;
	}
	.index button:hover { background: var(--raised); }
	.index button.on { border-left-color: var(--accent); background: var(--raised); }
	.iname { grid-area: name; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.idate { grid-area: date; font-size: 11px; color: var(--ink-faint); }
	.icount { grid-area: count; align-self: center; font-size: 13px; color: var(--clip); }
	.sum { margin-top: 10px; font-size: 11px; }

	.feed { display: grid; align-content: start; gap: 34px; padding: 22px 28px 80px; min-width: 0; }
	.session { display: grid; gap: 12px; scroll-margin-top: 12px; }
	.session header {
		position: sticky;
		top: 0;
		z-index: 2;
		display: grid;
		gap: 4px;
		padding: 10px 0 10px;
		background: linear-gradient(var(--bg) 85%, transparent);
	}
	.title { display: flex; align-items: baseline; gap: 14px; }
	.title h2 {
		font-family: 'Avenir Next', 'Avenir', system-ui, sans-serif;
		font-weight: 600;
		font-size: 22px;
		letter-spacing: -0.005em;
	}
	.more { font-size: 12px; color: var(--ink-soft); text-decoration: none; }
	.more:hover { color: var(--accent); }
	.meta { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: var(--ink-soft); }
	.meta .mono { font-size: 12px; }
	.green { color: var(--clip); }
	.due { color: var(--accent); }

	.videos { display: grid; gap: 8px; }
	.card {
		position: relative;
		display: flex;
		gap: 16px;
		padding: 8px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--surface);
	}
	.card :global(.thumb) { border-radius: 5px; }
	.card.ready:has(.fname:hover) { border-color: var(--line-strong); background: var(--raised); }
	.card:has(.fname:focus-visible) { outline: 2px solid var(--accent); outline-offset: 1px; }
	.text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; padding: 4px 6px 2px 0; }
	.line1 { display: flex; align-items: baseline; gap: 12px; }
	.fname { font-size: 15px; text-decoration: none; outline: none; }
	.fname::after { content: ''; position: absolute; inset: 0; }
	.card:not(.ready) .fname { color: var(--ink-soft); }
	.dur { font-size: 12px; color: var(--ink-faint); }
	.badge {
		padding: 1px 8px;
		border-radius: 10px;
		background: var(--clip-soft);
		color: var(--clip);
		font-size: 12px;
		font-weight: 600;
	}
	.badge.zero { background: var(--raised); color: var(--ink-faint); font-weight: 400; }
	.spacer { flex: 1; }
	.cue { font-size: 13px; color: var(--ink-soft); }
	.card.ready:has(.fname:hover) .cue { color: var(--accent); }
	.state { font-size: 12px; }
	.err { color: var(--danger); }
	.tally { font-size: 14px; color: var(--ink); flex: 1; }
	.map {
		position: relative;
		height: 14px;
		border-radius: 3px;
		background:
			repeating-linear-gradient(90deg, transparent 0 calc(10% - 1px), var(--line) calc(10% - 1px) 10%),
			var(--sunk);
	}
	.tick {
		position: absolute;
		top: 0;
		bottom: 0;
		z-index: 1;
		border-radius: 2px;
		background: var(--clip-bright);
	}
	.tick.tagged { background: var(--clip); }
	.tick:hover { background: var(--accent); }
</style>
