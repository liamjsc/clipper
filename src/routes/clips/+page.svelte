<script lang="ts">
	import { afterNavigate, goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { chipCount, CLIP_SORTS, clipsUrl, filterClips, highlightsUrl, NO_QUERY, readClipQuery, sortClipsBy, type ClipQuery, type ClipSort } from '$lib/clipFilter';
	import { formatLength } from '$lib/format';
	import { count } from '$lib/library';
	import { sessionLabel, videoUrl } from '$lib/sessions';
	import ClipCard from './ClipCard.svelte';

	let { data } = $props();

	const first = untrack(() => readClipQuery(page.url.searchParams));
	let query = $state<ClipQuery>(first.query);
	let sort = $state<ClipSort>(first.sort);

	afterNavigate(() => {
		// replaceState leaves page.url at the address the page loaded with, so read the address bar.
		({ query, sort } = readClipQuery(new URLSearchParams(location.search)));
	});

	/** Changes the filter or sort, and the URL with it, so the page can be linked as it stands. */
	function update(next: Partial<ClipQuery>, nextSort: ClipSort = sort) {
		query = { ...query, ...next };
		sort = nextSort;
		replaceState(clipsUrl(query, sort), {});
	}

	function pick<K extends 'sessionIds' | 'playerIds' | 'actionKeys' | 'videoIds'>(key: K, value: ClipQuery[K][number]) {
		const list = query[key] as (typeof value)[];
		update({ [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] });
	}

	const shown = $derived(sortClipsBy(filterClips(data.clips, query), sort));
	const totalS = $derived(shown.reduce((t, c) => t + c.outS - c.inS, 0));
	const filtered = $derived(Object.values(query).some((v) => v.length > 0));
	const picked = $derived(query.sessionIds.length + query.playerIds.length + query.actionKeys.length > 0);
	const videoName = (id: number) => data.videos.find((v) => v.id === id)?.fileName ?? `Video ${id}`;

	let playing = $state<number | null>(null);
	/** The card playing in place. A card the filter hides stops, and doesn't start again when it comes back. */
	$effect(() => {
		if (playing !== null && !shown.some((c) => c.id === playing)) playing = null;
	});

	let find = $state<HTMLInputElement>();
	let grid = $state<HTMLOListElement>();

	/**
	 * Moves the focus ring one card to the side, or one row up or down. Up and Down stay put at the
	 * grid's edge, except that Down onto a shorter last row lands on its last card.
	 */
	function move(key: string) {
		const thumbs = [...(grid?.querySelectorAll<HTMLElement>('[data-thumb]') ?? [])];
		if (!thumbs.length || !grid) return;
		const at = thumbs.findIndex((t) => t.parentElement?.contains(document.activeElement));
		const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
		const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[key] ?? 0;
		const last = thumbs.length - 1;
		let next = at + step;
		if (at === -1) next = 0;
		else if (Math.abs(step) === 1) next = Math.max(0, Math.min(last, next));
		else if (next < 0) next = at;
		else if (next > last) next = Math.floor(at / columns) < Math.floor(last / columns) ? last : at;
		thumbs[next].focus({ preventScroll: true });
		thumbs[next].scrollIntoView({ block: 'nearest' });
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea')) return;
		if (e.key === '/') {
			e.preventDefault();
			find?.focus();
			find?.select();
		} else if (e.key === 'Escape') {
			playing = null;
		} else if (e.key.startsWith('Arrow')) {
			e.preventDefault();
			move(e.key);
		} else if (e.key === 'e' || e.key === 'E') {
			const id = Number((document.activeElement?.closest('[data-card]') as HTMLElement | null)?.dataset.card);
			const clip = shown.find((c) => c.id === id);
			if (clip) goto(videoUrl(clip.fileName, clip.id));
		}
	}

	function findKey(e: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		if (e.key !== 'Escape') return;
		e.preventDefault();
		if (query.text) update({ text: '' });
		else e.currentTarget.blur();
	}

	const SORT_LABELS: Record<ClipSort, string> = { newest: 'Newest', oldest: 'Oldest', longest: 'Longest', shortest: 'Shortest' };
</script>

<svelte:head><title>Clips · clipper</title></svelte:head>

<svelte:window {onkeydown} />

<main class="page">
	<h1>Clips</h1>

	{#if data.clips.length === 0}
		<p class="empty soft">Cut some clips in the editor first. Open a video from <a href="/">Videos</a> and press I and O to mark one.</p>
	{:else}
		<section class="panel filters" aria-label="Filters">
			<div class="bar">
				<label class="find">
					<span class="sr">Find a clip</span>
					<input
						class="field"
						type="search"
						placeholder="Find a clip"
						value={query.text}
						oninput={(e) => update({ text: e.currentTarget.value })}
						onkeydown={findKey}
						bind:this={find}
						data-find
					/>
					<kbd aria-hidden="true">/</kbd>
				</label>
				<label class="sort">
					<span class="label">Sort</span>
					<select class="field" value={sort} onchange={(e) => update({}, e.currentTarget.value as ClipSort)} data-sort>
						{#each CLIP_SORTS as s (s)}<option value={s}>{SORT_LABELS[s]}</option>{/each}
					</select>
				</label>
				<span class="spacer"></span>
				<a class="btn primary create" href={highlightsUrl(query)} data-create>{picked ? 'Create highlight' : 'Create highlight from all clips'}</a>
			</div>
			<div class="groups">
				<div class="group">
					<h3>Session <span class="faint">{query.sessionIds.length ? '' : 'all'}</span></h3>
					<div class="chips">
						{#each data.sessions as s (s.id)}
							{@const n = chipCount(data.clips, query, { sessionIds: [s.id] })}
							<button class="fchip" class:on={query.sessionIds.includes(s.id)} class:none={!n} onclick={() => pick('sessionIds', s.id)} data-session={s.id} title={s.name}>
								{sessionLabel(s)} <span class="mono">{n}</span>
							</button>
						{/each}
					</div>
				</div>
				<div class="group">
					<h3>Player <span class="faint">{query.playerIds.length ? '' : 'anyone'}</span></h3>
					<div class="chips">
						{#each data.players as p (p.id)}
							{@const n = chipCount(data.clips, query, { playerIds: [p.id] })}
							<button class="fchip" class:on={query.playerIds.includes(p.id)} class:none={!n} onclick={() => pick('playerIds', p.id)} data-player={p.id} title={p.name}>
								{p.first} <span class="mono">{n}</span>
							</button>
						{/each}
					</div>
				</div>
				<div class="group">
					<h3>Play type <span class="faint">{query.actionKeys.length ? '' : 'any'}</span></h3>
					<div class="chips">
						{#each data.actions as a (a.key)}
							{@const n = chipCount(data.clips, query, { actionKeys: [a.key] })}
							<button class="fchip" class:on={query.actionKeys.includes(a.key)} class:none={!n} onclick={() => pick('actionKeys', a.key)} data-action={a.key}>
								{a.label} <span class="mono">{n}</span>
							</button>
						{/each}
					</div>
				</div>
			</div>
			{#if query.videoIds.length}
				<div class="videos">
					<h3>Video</h3>
					{#each query.videoIds as id (id)}
						<button class="fchip on" onclick={() => pick('videoIds', id)} data-video={id} title="Show clips from every video">
							<span class="mono">{videoName(id)}</span> ×
						</button>
					{/each}
				</div>
			{/if}
		</section>

		<div class="summary">
			<p class="total" data-total><b class="mono">{shown.length}</b> {shown.length === 1 ? 'clip' : 'clips'} · <b class="mono">{formatLength(totalS)}</b></p>
			{#if filtered}<button class="btn small" onclick={() => update(NO_QUERY)}>Clear filter</button>{/if}
			<span class="spacer"></span>
			<p class="keys faint"><kbd>/</kbd> find · arrows move · <kbd>Enter</kbd> plays · <kbd>E</kbd> opens the editor</p>
		</div>

		{#if shown.length === 0}
			<p class="empty soft">No clips match. <button class="link" onclick={() => update(NO_QUERY)}>Clear the filter.</button></p>
		{:else}
			<ol class="grid" bind:this={grid}>
				{#each shown as c (c.id)}
					<li><ClipCard clip={c} playing={playing === c.id} onplay={() => (playing = playing === c.id ? null : c.id)} /></li>
				{/each}
			</ol>
		{/if}
	{/if}
</main>

<style>
	.page { max-width: 1320px; margin: 0 auto; padding: 20px 16px 64px; display: grid; gap: 18px; }
	h1 { font-size: 24px; font-weight: 700; }
	.panel { display: grid; gap: 14px; padding: 14px 16px 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

	.bar { display: flex; align-items: center; gap: 14px; }
	.find { position: relative; flex: 0 1 360px; }
	.find .field { width: 100%; padding-right: 34px; }
	.find kbd { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); color: var(--ink-faint); pointer-events: none; }
	.find:focus-within kbd { opacity: 0; }
	.sort { display: flex; align-items: center; gap: 8px; }
	.spacer { flex: 1; }
	.create { height: 36px; padding: 0 16px; }

	.groups { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.3fr) minmax(0, 1fr); gap: 28px; }
	.group { display: grid; gap: 8px; align-content: start; min-width: 0; }
	h3 { font-size: 14px; font-weight: 600; }
	h3 .faint { font-weight: 400; margin-left: 4px; font-size: 13px; }
	.chips { display: flex; flex-wrap: wrap; gap: 6px; }
	.fchip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 28px;
		padding: 0 11px;
		border: 1px solid var(--line-strong);
		border-radius: 14px;
		background: var(--bg);
		cursor: pointer;
	}
	.fchip .mono { color: var(--ink-faint); font-size: 11px; }
	.fchip:hover { border-color: var(--ink-faint); }
	.fchip.none:not(.on) { color: var(--ink-faint); border-color: var(--line); }
	.fchip.on { border-color: var(--clip); background: var(--clip-soft); color: var(--ink); }
	.fchip.on .mono { color: var(--clip); }
	.videos { display: flex; align-items: center; gap: 10px; padding-top: 12px; border-top: 1px solid var(--line); }
	.videos .mono { color: var(--ink); font-size: 12px; }

	.summary { display: flex; align-items: baseline; gap: 14px; }
	.total { font-size: 15px; color: var(--ink-soft); }
	.total b { font-size: 22px; color: var(--ink); }
	.total b:first-child { color: var(--clip); }
	.keys { font-size: 12px; }
	.empty { padding: 32px 0; font-size: 15px; }
	.empty a { color: var(--accent); }
	.link { padding: 0; border: none; background: none; color: var(--accent); cursor: pointer; }
	.link:hover { text-decoration: underline; }

	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px; }
</style>
