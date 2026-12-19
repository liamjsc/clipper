<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { browse } from '$lib/browse.svelte';
	import { clipsUrl } from '$lib/clipFilter';
	import { OFFLINE_HINT } from '$lib/facts';
	import ImportZone from '$lib/components/ImportZone.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import { Importer } from '$lib/import.svelte';
	import { ProxyWatch } from '$lib/jobs.svelte';
	import { count, sessionTints } from '$lib/library';
	import { dateName, sessionUrl, videoUrl } from '$lib/sessions';
	import { deleteVideo } from '$lib/videos';
	import { formatClock } from '$lib/timecode';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type Video = PageData['sessions'][number]['videos'][number];

	const importer = new Importer(() => invalidateAll());
	const videos = $derived(data.sessions.flatMap((s) => s.videos));
	const watch = new ProxyWatch(() => videos);
	const clips = $derived(data.sessions.reduce((n, s) => n + s.facts.clips, 0));
	const tints = $derived(sessionTints(data.sessions));

	/** Sessions whose videos are hidden, kept in this browser across reloads. */
	const COLLAPSED = 'clipper:collapsed-sessions';
	let collapsed = $state.raw<ReadonlySet<number>>(new Set());
	let selectedId = $state<number | null>(null);

	onMount(() => {
		try {
			const ids: unknown = JSON.parse(localStorage.getItem(COLLAPSED) ?? '[]');
			collapsed = new Set(Array.isArray(ids) ? ids.filter((id) => Number.isInteger(id)) : []);
		} catch {
			localStorage.removeItem(COLLAPSED);
		}
	});

	function collapse(id: number) {
		const next = new Set(collapsed);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		collapsed = next;
		localStorage.setItem(COLLAPSED, JSON.stringify([...next]));
	}

	const visible = $derived(data.sessions.flatMap((s) => (collapsed.has(s.id) ? [] : s.videos)));
	const selected = $derived(visible.find((v) => v.id === selectedId) ?? visible[0] ?? null);
	const selectedSession = $derived(selected && data.sessions.find((s) => s.id === selected.sessionId));

	function onkeydown(e: KeyboardEvent) {
		if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea, dialog')) return;
		if (e.metaKey || e.ctrlKey || e.altKey || !selected) return;
		const i = visible.indexOf(selected);
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const next = visible[Math.max(0, Math.min(visible.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
			selectedId = next.id;
			document.querySelector(`[data-row="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Enter' && selected.playable) {
			goto(videoUrl(selected.fileName));
		}
	}

	let deleteError = $state('');

	async function remove(v: Video) {
		deleteError = '';
		try {
			if (await deleteVideo(v, v.facts.clips)) await invalidateAll();
		} catch (e) {
			deleteError = (e as Error).message;
		}
	}

	const recorded = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	/** A date as the group header shows it after a typed name: "Dec 11, 2026". */
	const monthDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
</script>

<svelte:head><title>Videos · clipper</title></svelte:head>

<svelte:window {onkeydown} />

<main class="home">
	<div class="toolbar">
		<h1>Videos</h1>
		{#if videos.length}<span class="faint totals">{count(videos.length, 'video')} · {count(clips, 'clip')}</span>{/if}
		<span class="spacer"></span>
		<a class="btn primary import" href="/import">Import videos</a>
	</div>

	{#if data.sessions.length === 0}
		<ImportZone
			{importer}
			variant="stage"
			title="No videos yet"
			hint="Drop videos from Finder or a camera’s SD card, or choose them, and clipper copies them into the library so the card is safe to eject. For footage already on this Mac or a drive, add its folder and clipper reads the videos where they are."
			onaddfolder={() => browse('addFolder')}
		/>
	{:else}
		{#if deleteError}<p class="banner" role="alert">{deleteError}</p>{/if}
		{#each data.imported.failed as f (f.fileName)}
			<p class="banner">Skipped <span class="mono">{f.fileName}</span>: {f.error}</p>
		{/each}

		<div class="bench">
			<div class="list">
				<table>
					<thead>
						<tr>
							<th>Video</th>
							<th>Recorded</th>
							<th class="num">Length</th>
							<th class="num">Clips</th>
							<th class="num">Untagged</th>
							<th>Proxy</th>
							<th><span class="sr">Delete</span></th>
						</tr>
					</thead>
					{#each data.sessions as s (s.id)}
						{@const shut = collapsed.has(s.id)}
						{@const date = dateName(s.date)}
						{@const typed = s.name !== date}
						<tbody data-session={s.id} class:shut style:--tint="var(--day-{tints.get(s.id)})">
							<tr class="group">
								<td colspan="7">
									<div class="ghead">
										<button class="caret" aria-expanded={!shut} aria-label="{shut ? 'Show' : 'Hide'} the videos of {s.name}" onclick={() => collapse(s.id)}>
											<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"
												><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg
											>
										</button>
										<div class="gbody">
										<h2>
											<a class="gdate" href={sessionUrl(s.id)}>{s.name}</a>
											{#if s.gym}<span class="ggym">· {s.gym}</span>{/if}
											{#if typed}<span class="gwhen">· {monthDate(s.date)}</span>{/if}
										</h2>
										<span class="gtail">
											<span class="gcount">{count(s.videos.length, 'video')} · {count(s.facts.clips, 'clip')}</span>
											<span class="spacer"></span>
											{#if s.facts.clips}
												<a class="btn small" href={clipsUrl({ sessionIds: [s.id] })} data-clips={s.id}>Clips</a>
												<a class="btn small" href="/highlights?session={s.id}" data-highlights={s.id}>Highlights</a>
											{/if}
										</span>
										</div>
									</div>
								</td>
							</tr>
							{#if !shut}
								{#each s.videos as v (v.id)}
									<tr
										class="row"
										class:on={selected?.id === v.id}
										class:offline={v.state === 'offline'}
										data-row={v.id}
										onclick={() => (selectedId = v.id)}
										ondblclick={() => v.playable && goto(videoUrl(v.fileName))}
									>
										<td>
											<div class="video">
												<Thumb id={v.id} sprite={v.sprite} height={27} dim={v.state !== 'ready' && v.state !== 'offline'} />
												<span class="mono">{v.fileName}</span>
											</div>
										</td>
										<td class="mono faint">{recorded(v.recordedAt)}</td>
										<td class="num mono">{formatClock(v.durationS)}</td>
										<td class="num mono" class:green={v.facts.clips > 0}>{v.facts.clips}</td>
										<td class="num mono" class:due={v.facts.untagged > 0}>{v.facts.untagged}</td>
										<td class="proxy {v.state}" title={v.state === 'offline' ? OFFLINE_HINT : undefined}>
											{#if v.state === 'encoding'}{watch.percent(v.id)}%{:else if v.state === 'offline'}not on this disk{:else}{v.state}{/if}
										</td>
										<td class="del">
											<button
												class="btn small danger"
												aria-label="Delete {v.fileName}"
												data-delete={v.id}
												onclick={(e) => {
													e.stopPropagation();
													void remove(v);
												}}
												ondblclick={(e) => e.stopPropagation()}>Delete</button
											>
										</td>
									</tr>
								{/each}
							{/if}
						</tbody>
					{/each}
				</table>
				<p class="foot faint">↑ ↓ move, Enter or double-click opens.</p>
			</div>

			<aside class="inspector" data-testid="inspector">
				{#if selected && selectedSession}
					<Thumb id={selected.id} sprite={selected.sprite} height={186} dim={selected.state !== 'ready'} />
					<div class="ihead">
						<a class="mono iname" href={videoUrl(selected.fileName)}>{selected.fileName}</a>
						<p class="faint">{[dateName(selectedSession.date), selectedSession.gym].filter(Boolean).join(' · ')} · {formatClock(selected.durationS)}</p>
					</div>
					{#if selected.playable}
						<a class="btn primary open" href={videoUrl(selected.fileName)}>Open in editor</a>
					{:else if selected.state !== 'offline'}
						<p class="soft">The editor opens once its proxy is ready ({selected.state}).</p>
					{/if}
					{#if selected.state === 'offline'}
						<p class="soft" data-offline-note>The original isn’t on this disk. {OFFLINE_HINT}</p>
					{/if}
					<h2>
						{count(selected.clips.length, 'clip')}
						{#if selected.facts.untagged}<span class="due">· {selected.facts.untagged} untagged</span>{/if}
					</h2>
					<ol class="iclips">
						{#each selected.clips as c (c.id)}
							<li>
								<a href={videoUrl(selected.fileName, c.id)} data-clip={c.id}>
									<span class="n mono">{c.n}</span>
									<span class="cname">{c.title}</span>
									<span class="ctime mono faint">{formatClock(c.inS)} · {(c.outS - c.inS).toFixed(1)}s</span>
								</a>
								<span class="ctags">{#each c.chips as chip, i (i)}<span class="chip small">{chip}</span>{:else}<span class="faint">Untagged</span>{/each}</span>
							</li>
						{:else}
							<li class="faint none">No clips yet. Open it in the editor and press I and O to mark one.</li>
						{/each}
					</ol>
					{#if selected.clips.length}
						<a class="browse" href={clipsUrl({ videoIds: [selected.id] })} data-browse={selected.id}>Browse all clips from this video</a>
					{/if}
				{:else}
					<p class="faint">Open a day to see its videos.</p>
				{/if}
			</aside>
		</div>
	{/if}
</main>

<style>
	.home { padding: 16px 20px 40px; display: grid; gap: 14px; font-size: 13px; }
	.toolbar { display: flex; align-items: baseline; gap: 14px; }
	h1 { font-size: 18px; }
	.totals { font-size: 13px; }
	.spacer { flex: 1; }
	.import { align-self: center; height: 36px; padding: 0 18px; font-size: 14px; }

	.bench { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 20px; align-items: start; }
	.list { min-width: 0; overflow-x: auto; container-type: inline-size; }
	table { width: 100%; border-collapse: collapse; }
	th {
		position: sticky;
		top: 0;
		z-index: 1;
		padding: 6px 10px;
		background: var(--bg);
		border-bottom: 1px solid var(--line);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		text-align: left;
		color: var(--ink-faint);
	}
	th.num { text-align: right; }
	td { padding: 0 10px; height: 38px; border-bottom: 1px solid var(--line); white-space: nowrap; }
	td.num { text-align: right; }

	.group td { height: auto; padding: 26px 10px 10px 0; border-bottom: 2px solid var(--tint); }
	tbody:first-of-type .group td { padding-top: 14px; }
	.shut .group td { border-bottom-color: var(--line); }
	/*
	 * The list scrolls sideways when its rows are wider than it, and a header spans the whole table.
	 * So a header is no wider than the list's visible width and stays at its left edge, and the count
	 * and buttons wrap under the title rather than past the right edge.
	 */
	.ghead { position: sticky; left: 0; display: flex; align-items: flex-start; gap: 12px; max-width: calc(100cqw - 10px); }
	.gbody { display: flex; flex: 1; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; min-width: 0; }
	.gtail { display: flex; flex: 1 0 auto; align-items: center; gap: 12px; }
	.caret { width: 22px; height: 22px; flex: none; margin-top: 3px; border: none; border-radius: var(--radius-sm); background: none; color: var(--ink-soft); cursor: pointer; padding: 0; }
	.caret:hover { color: var(--ink); background: var(--raised); }
	.caret svg { margin: auto; transition: transform 0.15s; }
	.shut .caret svg { transform: rotate(-90deg); }
	.ghead h2 { display: flex; align-items: baseline; gap: 8px; min-width: 0; font-size: 22px; font-weight: 650; letter-spacing: -0.01em; line-height: 1.2; }
	.gdate { text-decoration: none; }
	.gdate:hover { color: var(--accent); }
	.ggym { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 17px; font-weight: 500; color: var(--ink-soft); }
	.gwhen { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 15px; font-weight: 400; color: var(--ink-faint); }
	.gcount { font-size: 12px; color: var(--ink-faint); white-space: nowrap; }

	.row td { background: var(--surface); }
	.row td:first-child { box-shadow: inset 3px 0 0 color-mix(in srgb, var(--tint) 55%, transparent); }
	.row { cursor: default; }
	.row:hover td { background: var(--raised); }
	.row.on td { background: color-mix(in srgb, var(--accent) 10%, var(--surface)); }
	.row.on td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
	.row.offline { opacity: 0.45; }
	.video { display: flex; align-items: center; gap: 10px; padding-left: 22px; }
	.video :global(.thumb) { border-radius: 2px; }
	.green { color: var(--clip); }
	.due { color: var(--accent); }
	.proxy { font-size: 12px; color: var(--ink-faint); }
	.proxy.ready { color: var(--ok); }
	.proxy.failed, .proxy.missing { color: var(--danger); }
	.proxy.offline { color: var(--ink-soft); }
	.proxy.encoding { color: var(--accent); }
	.del { width: 1%; text-align: right; }
	.del .btn { opacity: 0; }
	.row:hover .del .btn, .del .btn:focus-visible { opacity: 1; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	.foot { padding: 10px 10px 0; font-size: 12px; }

	.inspector {
		position: sticky;
		top: 12px;
		display: grid;
		gap: 10px;
		padding: 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
		max-height: calc(100vh - 24px);
		overflow-y: auto;
	}
	.inspector :global(.thumb) { border-radius: 4px; }
	.ihead { display: grid; gap: 2px; }
	.iname { font-size: 14px; text-decoration: none; }
	.iname:hover { color: var(--accent); }
	.open { justify-content: center; }
	.inspector h2 { font-size: 13px; margin-top: 4px; }
	.iclips { display: grid; gap: 2px; }
	.iclips li { display: grid; gap: 3px; padding: 6px 4px; border-bottom: 1px solid var(--line); }
	.iclips a { display: grid; grid-template-columns: 22px 1fr auto; gap: 8px; align-items: baseline; text-decoration: none; }
	.iclips a:hover .cname { color: var(--accent); }
	.n { color: var(--clip); font-size: 12px; }
	.cname { font-weight: 600; }
	.ctime { font-size: 11px; }
	.ctags { display: flex; flex-wrap: wrap; gap: 3px; padding-left: 30px; font-size: 12px; }
	.chip.small { height: 18px; padding: 0 6px; font-size: 11px; }
	.none { padding: 8px 4px; }
	.browse { justify-self: start; padding: 2px 4px; color: var(--accent); font-size: 12px; text-decoration: none; }
	.browse:hover { text-decoration: underline; }
</style>
