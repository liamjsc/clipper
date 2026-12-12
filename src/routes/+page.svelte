<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { browse } from '$lib/browse.svelte';
	import { firstName } from '$lib/clips';
	import ImportZone from '$lib/components/ImportZone.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import { sumFacts, VIDEO_STATES } from '$lib/facts';
	import { Importer } from '$lib/import.svelte';
	import { ProxyWatch } from '$lib/jobs.svelte';
	import { count, filtering, matchClips, NO_FILTER, sessionTints, type ClipFilter } from '$lib/library';
	import { sessionUrl, videoUrl } from '$lib/sessions';
	import { deleteVideo } from '$lib/videos';
	import { formatClock } from '$lib/timecode';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type Session = PageData['sessions'][number];
	type Video = Session['videos'][number];
	type Row = Video & { matched: Video['clips'] };

	const importer = new Importer(() => invalidateAll());
	const videos = $derived(data.sessions.flatMap((s) => s.videos));
	const watch = new ProxyWatch(() => videos);
	const all = $derived(sumFacts(data.sessions.map((s) => s.facts)));
	const tints = $derived(sessionTints(data.sessions));

	let filter = $state.raw<ClipFilter>(NO_FILTER);
	let only = $state<string>('all');
	let collapsed = $state.raw<ReadonlySet<number>>(new Set());
	let selectedId = $state<number | null>(null);

	type SortKey = 'recorded' | 'name' | 'duration' | 'clips' | 'untagged' | 'proxy';
	let sort = $state<{ key: SortKey; dir: 1 | -1 }>({ key: 'recorded', dir: 1 });
	const SORT: Record<SortKey, (r: Row) => number | string> = {
		recorded: (r) => r.recordedAt,
		name: (r) => r.fileName,
		duration: (r) => r.durationS,
		clips: (r) => r.matched.length,
		untagged: (r) => r.facts.untagged,
		proxy: (r) => VIDEO_STATES.indexOf(r.state)
	};
	const COLUMNS: { key: SortKey; label: string; num?: boolean }[] = [
		{ key: 'name', label: 'Video' },
		{ key: 'recorded', label: 'Recorded' },
		{ key: 'duration', label: 'Length', num: true },
		{ key: 'clips', label: 'Clips', num: true },
		{ key: 'untagged', label: 'Untagged', num: true },
		{ key: 'proxy', label: 'Proxy' }
	];

	function sortBy(key: SortKey) {
		sort = sort.key === key ? { key, dir: sort.dir === 1 ? -1 : 1 } : { key, dir: key === 'clips' || key === 'untagged' ? -1 : 1 };
	}

	const groups = $derived(
		data.sessions
			.filter((s) => only === 'all' || String(s.id) === only)
			.map((s) => {
				const by = SORT[sort.key];
				const rows: Row[] = s.videos
					.map((v) => ({ ...v, matched: matchClips(v.clips, filter) }))
					.filter((r) => !filtering(filter) || r.matched.length > 0)
					.sort((a, b) => (by(a) < by(b) ? -1 : by(a) > by(b) ? 1 : 0) * sort.dir);
				return { session: s, rows, matched: rows.reduce((n, r) => n + r.matched.length, 0) };
			})
			.filter((g) => !filtering(filter) || g.rows.length > 0)
	);
	const visible = $derived(groups.flatMap((g) => (collapsed.has(g.session.id) ? [] : g.rows)));
	const selected = $derived(visible.find((r) => r.id === selectedId) ?? visible[0] ?? null);
	const selectedSession = $derived(selected && data.sessions.find((s) => s.id === selected.sessionId));

	function toggle(kind: 'players' | 'actions', id: number) {
		const next = new Set(filter[kind]);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		filter = { ...filter, [kind]: next, untagged: false };
	}

	function collapse(id: number) {
		const next = new Set(collapsed);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		collapsed = next;
	}


	function onkeydown(e: KeyboardEvent) {
		if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea, dialog')) return;
		if (e.metaKey || e.ctrlKey || e.altKey || !selected) return;
		const i = visible.indexOf(selected);
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const next = visible[Math.max(0, Math.min(visible.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
			selectedId = next.id;
			document.querySelector(`[data-row="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Enter' && selected.state === 'ready') {
			goto(videoUrl(selected.fileName));
		}
	}

	let deleteError = $state('');

	async function remove(r: Row) {
		deleteError = '';
		try {
			if (await deleteVideo(r, r.facts.clips)) await invalidateAll();
		} catch (e) {
			deleteError = (e as Error).message;
		}
	}

	const shown = $derived(visible.length);
	const shownClips = $derived(groups.reduce((n, g) => n + g.matched, 0));
	const tagText = (t: Video['clips'][number]['tags'][number]) => (t.playerName ? `${t.actionLabel} · ${firstName(t.playerName)}` : t.actionLabel);
</script>

<svelte:head><title>Library · clipper</title></svelte:head>

<svelte:window {onkeydown} />

<main class="lib">
	<div class="toolbar">
		<h1>Library</h1>
		<select class="field" bind:value={only} aria-label="Session">
			<option value="all">All sessions ({data.sessions.length})</option>
			{#each data.sessions as s (s.id)}<option value={String(s.id)}>{s.name}</option>{/each}
		</select>
		<span class="spacer"></span>
		<span class="faint totals mono">{count(videos.length, 'video')} · {count(all.clips, 'clip')} · {count(all.actions.reduce((n, a) => n + a.count, 0), 'tag')} · {count(all.players.length, 'player')}</span>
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
		<div class="filters" role="group" aria-label="Filter clips">
			<span class="flabel">Players</span>
			{#each all.players as p (p.id)}
				<button class="fchip" class:on={filter.players.has(p.id)} onclick={() => toggle('players', p.id)} data-filter-player={p.id}>
					{firstName(p.label)} <span class="mono">{p.count}</span>
				</button>
			{/each}
			<span class="flabel">Actions</span>
			{#each all.actions as a (a.id)}
				<button class="fchip" class:on={filter.actions.has(a.id)} onclick={() => toggle('actions', a.id)} data-filter-action={a.id}>
					{a.label} <span class="mono">{a.count}</span>
				</button>
			{/each}
			<button class="fchip due" class:on={filter.untagged} onclick={() => (filter = { ...NO_FILTER, untagged: !filter.untagged })} data-filter-untagged>
				Untagged <span class="mono">{all.untagged}</span>
			</button>
			{#if filtering(filter)}<button class="clear" onclick={() => (filter = NO_FILTER)}>Clear</button>{/if}
		</div>

		{#if deleteError}<p class="banner" role="alert">{deleteError}</p>{/if}
		{#each data.imported.failed as f (f.fileName)}
			<p class="banner">Skipped <span class="mono">{f.fileName}</span>: {f.error}</p>
		{/each}

		<div class="bench">
			<div class="frame">
				<table>
					<thead>
						<tr>
							{#each COLUMNS as c (c.key)}
								<th class:num={c.num} aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
									<button onclick={() => sortBy(c.key)}>{c.label}{#if sort.key === c.key}<span class="arrow">{sort.dir === 1 ? '↑' : '↓'}</span>{/if}</button>
								</th>
							{/each}
							<th><span class="sr">Delete</span></th>
						</tr>
					</thead>
					{#each groups as g (g.session.id)}
						{@const s = g.session}
						{@const shut = collapsed.has(s.id)}
						<tbody data-session={s.id} style:--tint="var(--day-{tints.get(s.id)})">
							<tr class="group">
								<td colspan="2">
									<div class="gcell">
										<button class="caret" aria-expanded={!shut} aria-label="{shut ? 'Show' : 'Hide'} {s.name}" onclick={() => collapse(s.id)}>{shut ? '▸' : '▾'}</button>
										<a class="gname" href={sessionUrl(s.id)}>{s.name}</a>
										{#if s.gym}<span class="soft">{s.gym}</span>{/if}
										<span class="faint">{count(s.videos.length, 'video')} · {count(s.facts.clips, 'clip')}</span>
										{#if s.facts.clips}<a class="btn small ghl" href="/highlights?session={s.id}" data-highlights={s.id}>Highlights</a>{/if}
									</div>
								</td>
								<td class="num mono">{formatClock(s.durationS)}</td>
								<td class="num mono green">{filtering(filter) ? `${g.matched}/${s.facts.clips}` : s.facts.clips}</td>
								<td class="num mono" class:due={s.facts.untagged > 0}>{s.facts.untagged}</td>
								<td class="mono faint">{s.states.ready}/{s.videos.length} ready</td>
								<td></td>
							</tr>
							{#if !shut}
								{#each g.rows as r (r.id)}
									<tr
										class="row"
										class:on={selected?.id === r.id}
										data-row={r.id}
										onclick={() => (selectedId = r.id)}
										ondblclick={() => r.state === 'ready' && goto(videoUrl(r.fileName))}
									>
										<td>
											<div class="video">
												<Thumb id={r.id} sprite={r.sprite} height={27} dim={r.state !== 'ready'} />
												<span class="mono">{r.fileName}</span>
											</div>
										</td>
										<td class="mono faint">{new Date(r.recordedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</td>
										<td class="num mono">{formatClock(r.durationS)}</td>
										<td class="num mono" class:green={r.matched.length > 0}>{filtering(filter) ? `${r.matched.length}/${r.facts.clips}` : r.facts.clips}</td>
										<td class="num mono" class:due={r.facts.untagged > 0}>{r.facts.untagged}</td>
										<td class="proxy {r.state}">
											{#if r.state === 'encoding'}{watch.percent(r.id)}%{:else}{r.state}{/if}
										</td>
										<td class="del">
											<button
												class="btn small danger"
												aria-label="Delete {r.fileName}"
												data-delete={r.id}
												onclick={(e) => {
													e.stopPropagation();
													void remove(r);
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
				<p class="foot faint">
					Showing {count(shown, 'video')} and {count(shownClips, 'clip')}{filtering(filter) ? ' that match' : ''}. ↑ ↓ move, Enter opens, double-click opens.
				</p>
			</div>

			<aside class="inspector" data-testid="inspector">
				{#if selected && selectedSession}
					{@const list = matchClips(selected.clips, filter)}
					<Thumb id={selected.id} sprite={selected.sprite} height={186} dim={selected.state !== 'ready'} />
					<div class="ihead">
						<p class="mono iname">{selected.fileName}</p>
						<p class="faint">{selectedSession.name} · {formatClock(selected.durationS)}</p>
					</div>
					{#if selected.state === 'ready'}
						<a class="btn primary open" href={videoUrl(selected.fileName)}>Open in editor</a>
					{:else}
						<p class="soft">The editor opens once its proxy is ready ({selected.state}).</p>
					{/if}
					<h2>
						{filtering(filter) ? `${list.length} of ${count(selected.clips.length, 'clip')}` : count(selected.clips.length, 'clip')}
						{#if selected.facts.untagged && !filter.untagged}<span class="due">· {selected.facts.untagged} untagged</span>{/if}
					</h2>
					<ol class="iclips">
						{#each list as c (c.id)}
							<li>
								<a href={videoUrl(selected.fileName, c.id)} data-clip={c.id}>
									<span class="n mono">{c.n}</span>
									<span class="cname">{c.name}</span>
									<span class="ctime mono faint">{formatClock(c.inS)} · {(c.outS - c.inS).toFixed(1)}s</span>
								</a>
								{#if c.tags.length}
									<span class="ctags">{#each c.tags as t (t.id)}<span class="chip small">{tagText(t)}</span>{/each}</span>
								{/if}
							</li>
						{:else}
							<li class="faint none">{selected.clips.length ? 'No clips match the filter.' : 'No clips yet. Open it in the editor and press I and O to mark one.'}</li>
						{/each}
					</ol>
				{:else}
					<p class="faint">No video matches the filter.</p>
				{/if}
			</aside>
		</div>
	{/if}
</main>

<style>
	.lib { padding: 16px 20px 40px; display: grid; gap: 12px; font-size: 13px; }
	.toolbar { display: flex; align-items: center; gap: 14px; }
	h1 { font-size: 18px; }
	.toolbar select { height: 30px; min-width: 240px; }
	.spacer { flex: 1; }
	.totals { font-size: 12px; }
	.import { height: 36px; padding: 0 18px; font-size: 14px; }

	.filters { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
	.flabel { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--ink-faint); margin: 0 2px 0 10px; }
	.flabel:first-child { margin-left: 0; }
	.fchip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 26px;
		padding: 0 10px;
		border: 1px solid var(--line-strong);
		border-radius: 13px;
		background: var(--surface);
		cursor: pointer;
	}
	.fchip .mono { color: var(--ink-faint); font-size: 11px; }
	.fchip:hover { border-color: var(--ink-faint); }
	.fchip.on { border-color: var(--clip); background: var(--clip-soft); color: var(--ink); }
	.fchip.on .mono { color: var(--clip); }
	.fchip.due.on { border-color: var(--accent); background: var(--accent-soft); }
	.fchip.due.on .mono { color: var(--accent); }
	.clear { border: none; background: none; color: var(--ink-soft); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }

	.bench { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 16px; align-items: start; }
	.frame { min-width: 0; overflow-x: auto; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
	table { width: 100%; border-collapse: collapse; }
	th {
		position: sticky;
		top: 0;
		z-index: 1;
		padding: 0;
		background: var(--raised);
		border-bottom: 1px solid var(--line-strong);
		text-align: left;
	}
	th button {
		width: 100%;
		padding: 8px 10px;
		border: none;
		background: none;
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		text-align: inherit;
		color: var(--ink-soft);
		cursor: pointer;
	}
	th button:hover { color: var(--ink); }
	th.num { text-align: right; }
	.arrow { margin-left: 4px; color: var(--accent); }
	td { padding: 0 10px; height: 38px; border-bottom: 1px solid var(--line); white-space: nowrap; }
	td.num { text-align: right; }
	tbody td { background: color-mix(in srgb, var(--tint) 7%, var(--surface)); }
	tbody td:first-child { box-shadow: inset 3px 0 0 var(--tint); }
	.group td { height: 44px; background: color-mix(in srgb, var(--tint) 16%, var(--surface)); border-top: 2px solid var(--bg); border-bottom-color: var(--line-strong); }
	.gcell { display: flex; align-items: center; gap: 10px; }
	.caret { width: 18px; border: none; background: none; color: var(--ink-soft); cursor: pointer; padding: 0; }
	.gname { font-weight: 600; text-decoration: none; }
	.gname:hover { color: var(--accent); }
	.ghl { margin-left: 4px; }
	.row { cursor: default; }
	.row:hover td { background: color-mix(in srgb, var(--tint) 13%, var(--raised)); }
	.row.on td { background: color-mix(in srgb, var(--accent) 10%, var(--surface)); }
	.row.on td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
	.video { display: flex; align-items: center; gap: 10px; padding-left: 28px; }
	.video :global(.thumb) { border-radius: 2px; }
	.green { color: var(--clip); }
	.due { color: var(--accent); }
	.proxy { font-size: 12px; color: var(--ink-faint); }
	.proxy.ready { color: var(--ok); }
	.proxy.failed, .proxy.missing { color: var(--danger); }
	.proxy.encoding { color: var(--accent); }
	.del { width: 1%; text-align: right; }
	.del .btn { opacity: 0.35; }
	.row:hover .del .btn, .del .btn:focus-visible { opacity: 1; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	.foot { padding: 8px 10px; font-size: 12px; }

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
	.iname { font-size: 14px; }
	.open { justify-content: center; }
	.inspector h2 { font-size: 13px; margin-top: 4px; }
	.iclips { display: grid; gap: 2px; }
	.iclips li { display: grid; gap: 3px; padding: 6px 4px; border-bottom: 1px solid var(--line); }
	.iclips a { display: grid; grid-template-columns: 22px 1fr auto; gap: 8px; align-items: baseline; text-decoration: none; }
	.iclips a:hover .cname { color: var(--accent); }
	.n { color: var(--clip); font-size: 12px; }
	.cname { font-weight: 600; }
	.ctime { font-size: 11px; }
	.ctags { display: flex; flex-wrap: wrap; gap: 3px; padding-left: 30px; }
	.chip.small { height: 18px; padding: 0 6px; font-size: 11px; }
	.none { padding: 8px 4px; }
</style>
