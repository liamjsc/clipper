<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import { REEL_AUDIO, REEL_ORDERS, type ReelAudio, type ReelOrder } from '$lib/domain';
	import { formatLength, formatWhen } from '$lib/format';
	import { count } from '$lib/library';
	import { PAD_MAX_S, PAD_STEP_S, reelSpecOf, sameSpec, TITLE_LENGTHS, type ReelFilter, type ReelSpec } from '$lib/reels';
	import type { ReelRow } from '$lib/server/reels';
	import { formatTimecode, toFrame } from '$lib/timecode';

	let { data } = $props();

	type LiveReel = ReelRow & { part?: number; parts?: number };

	const first = untrack(() => data);
	let spec = $state<ReelSpec>(structuredClone(first.spec));
	let name = $state(first.name);
	let current = $state<number | null>(first.current);
	let preview = $state.raw(first.preview);
	let reels = $state.raw<LiveReel[]>(first.reels);
	let playing = $state<number | null>(null);
	let autoplay = $state(false);
	let error = $state('');
	let sending = $state(false);

	$effect(() => {
		const d = data;
		untrack(() => {
			spec = structuredClone(d.spec);
			name = d.name;
			current = d.current;
			preview = d.preview;
			reels = d.reels;
		});
	});

	const ORDER_LABELS: Record<ReelOrder, string> = { time: 'Time', player: 'Player', shuffle: 'Shuffle' };
	const AUDIO_LABELS: Record<ReelAudio, string> = { original: 'Original', none: 'None' };
	const PADS = [
		['padBeforeS', 'Before'],
		['padAfterS', 'After']
	] as const;

	let asked = 0;
	$effect(() => {
		const q = new URLSearchParams({
			filter: JSON.stringify(spec.filter),
			pad_before: String(spec.padBeforeS),
			pad_after: String(spec.padAfterS),
			order: spec.order,
			title: String(spec.titleS)
		});
		const n = ++asked;
		const timer = setTimeout(async () => {
			const res = await fetch(`/api/reels/preview?${q}`);
			if (n === asked && res.ok) preview = await res.json();
		}, 120);
		return () => clearTimeout(timer);
	});

	const busy = $derived(reels.some((r) => r.status === 'queued' || r.status === 'rendering'));
	const reel = $derived(reels.find((r) => r.id === current) ?? null);
	const changed = $derived(reel !== null && (!sameSpec(spec, reelSpecOf(reel)) || (name.trim() || preview.name) !== reel.name));

	async function poll() {
		const res = await fetch('/api/reels');
		if (res.ok) reels = await res.json();
	}

	$effect(() => {
		void poll();
	});

	$effect(() => {
		if (!busy) return;
		const timer = setInterval(poll, 600);
		return () => clearInterval(timer);
	});

	function pick<K extends 'sessionIds' | 'playerIds' | 'actionKeys'>(key: K, value: ReelFilter[K][number]) {
		const list = spec.filter[key] as (typeof value)[];
		spec.filter[key] = (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]) as ReelFilter[K];
	}

	const step = (s: number, by: number) => Math.min(PAD_MAX_S, Math.max(0, Math.round((s + by) / PAD_STEP_S) * PAD_STEP_S));
	const titleAt = (by: number) => TITLE_LENGTHS[TITLE_LENGTHS.indexOf(spec.titleS as (typeof TITLE_LENGTHS)[number]) + by];

	function setUrl(id: number | null) {
		const url = new URL(page.url);
		url.search = id === null ? '' : `?reel=${id}`;
		replaceState(url, {});
	}

	async function render() {
		error = '';
		sending = true;
		const res = await fetch(current === null ? '/api/reels' : `/api/reels/${current}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ name, ...spec })
		});
		sending = false;
		if (!res.ok) {
			error = (await res.json().catch(() => null))?.message ?? `Render failed (${res.status})`;
			return;
		}
		current = (await res.json()).id;
		autoplay = true;
		setUrl(current);
		await poll();
	}

	function open(r: LiveReel, play: boolean) {
		current = r.id;
		name = r.name;
		spec = reelSpecOf(r);
		autoplay = play;
		error = '';
		setUrl(r.id);
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	function startNew() {
		current = null;
		name = '';
		error = '';
		setUrl(null);
	}

	async function remove(r: LiveReel) {
		if (!confirm(`Delete “${r.name}” and its video file?`)) return;
		await fetch(`/api/reels/${r.id}`, { method: 'DELETE' });
		if (current === r.id) startNew();
		await poll();
	}

	function reveal(r: LiveReel) {
		fetch('/api/reveal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reelId: r.id }) });
	}

	/** What the render is doing: the clip it is on, or joining the parts. */
	function stage(r: LiveReel): string {
		if (r.status === 'queued') return 'Waiting for the encoder';
		if (r.part === undefined || !r.parts) return 'Starting';
		if (r.part === 0) return 'Opening title';
		if (r.progress >= 0.97) return 'Joining the clips';
		return `Clip ${r.part} of ${r.parts}`;
	}

	const span = (l: (typeof preview.lines)[number]) => {
		const fps = l.clip.sourceFps;
		return `${formatTimecode(toFrame(l.inS, fps), fps)} → ${formatTimecode(toFrame(l.outS, fps), fps)}`;
	};
	const renderedOn = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
	const fileOf = (path: string | null) => path?.split('/').at(-1) ?? '';
</script>

<svelte:head><title>Highlights · clipper</title></svelte:head>

<main class="page">
	<header class="head">
		<h1>Highlights</h1>
		<p class="soft">Pick sessions, players, and actions. Every clip that matches goes into one video, in order, with a little room on each side.</p>
	</header>

	<div class="build">
		<aside class="filter" aria-label="Reel filter">
			<section>
				<h2>Sessions <span class="faint">{spec.filter.sessionIds.length ? '' : 'all'}</span></h2>
				<div class="chips">
					{#each data.sessions as s (s.id)}
						<button class="fchip" class:on={spec.filter.sessionIds.includes(s.id)} onclick={() => pick('sessionIds', s.id)} data-session={s.id}>
							{s.name} <span class="mono">{s.clips}</span>
						</button>
					{/each}
				</div>
			</section>
			<section>
				<h2>Players <span class="faint">{spec.filter.playerIds.length ? '' : 'anyone'}</span></h2>
				<div class="chips">
					{#each data.players as p (p.id)}
						<button class="fchip" class:on={spec.filter.playerIds.includes(p.id)} onclick={() => pick('playerIds', p.id)} data-player={p.id} title={p.name}>
							{p.first} <span class="mono">{p.clips}</span>
						</button>
					{/each}
				</div>
			</section>
			<section>
				<h2>Actions <span class="faint">{spec.filter.actionKeys.length ? '' : 'any'}</span></h2>
				<div class="chips">
					{#each data.actions as a (a.key)}
						<button class="fchip" class:on={spec.filter.actionKeys.includes(a.key)} onclick={() => pick('actionKeys', a.key)} data-action={a.key}>
							{a.label} <span class="mono">{a.clips}</span>
						</button>
					{/each}
				</div>
			</section>

			<section class="settings">
				<div class="row">
					<span class="label">Order</span>
					<div class="seg" role="group" aria-label="Order">
						{#each REEL_ORDERS as o (o)}<button class:on={spec.order === o} onclick={() => (spec.order = o)}>{ORDER_LABELS[o]}</button>{/each}
					</div>
				</div>
				<div class="row top">
					<span class="label">Padding</span>
					<div class="stack">
						{#each PADS as [key, label] (key)}
							<span class="stepper" data-pad={key}>
								<span class="faint side">{label}</span>
								<button aria-label="{label} less" disabled={spec[key] <= 0} onclick={() => (spec[key] = step(spec[key], -PAD_STEP_S))}>−</button>
								<b class="mono">{spec[key].toFixed(1)} s</b>
								<button aria-label="{label} more" disabled={spec[key] >= PAD_MAX_S} onclick={() => (spec[key] = step(spec[key], PAD_STEP_S))}>+</button>
							</span>
						{/each}
						<p class="help faint">Liam clips tight, so pad for music.</p>
					</div>
				</div>
				<div class="row">
					<span class="label">Audio</span>
					<div class="seg" role="group" aria-label="Audio">
						{#each REEL_AUDIO as a (a)}<button class:on={spec.audio === a} onclick={() => (spec.audio = a)}>{AUDIO_LABELS[a]}</button>{/each}
					</div>
				</div>
				<div class="row top">
					<span class="label">Title</span>
					<div class="stack">
						<input class="field" bind:value={name} placeholder={preview.name} aria-label="Title" />
						<span class="stepper" data-title>
							<span class="faint side">Hold</span>
							<button aria-label="Shorter title" disabled={titleAt(-1) === undefined} onclick={() => (spec.titleS = titleAt(-1) ?? spec.titleS)}>−</button>
							<b class="mono">{spec.titleS ? `${spec.titleS.toFixed(1)} s` : 'Off'}</b>
							<button aria-label="Longer title" disabled={titleAt(1) === undefined} onclick={() => (spec.titleS = titleAt(1) ?? spec.titleS)}>+</button>
						</span>
						<p class="help faint">The title shows over clip 1’s first frame, then fades into the clip.</p>
					</div>
				</div>
			</section>
		</aside>

		<section class="result" aria-label="Reel">
			<div class="summary">
				<p class="total" data-total><b class="mono">{preview.lines.length}</b> {preview.lines.length === 1 ? 'clip' : 'clips'} · <b class="mono">{formatLength(preview.durationS)}</b></p>
				{#if preview.dates}<p class="faint">{preview.dates}</p>{/if}
			</div>

			<ol class="lines">
				{#each preview.lines as l, i (l.clip.id)}
					<li data-line={l.clip.id}>
						<div class="line">
							<span class="n mono">{i + 1}</span>
							<button class="thumb-btn" onclick={() => (playing = playing === l.clip.id ? null : l.clip.id)} aria-label="Play {l.clip.name}">
								<Thumb id={l.clip.sourceId} sprite={l.clip.sprite} seconds={l.clip.inS} height={40} />
								<span class="play">{playing === l.clip.id ? '■' : '▶'}</span>
							</button>
							<span class="text">
								<span class="name">{l.clip.name}</span>
								<span class="faint mono small">{l.clip.sessionName} · {l.clip.fileName} {span(l)}</span>
							</span>
							<span class="mono len">{(l.outS - l.inS).toFixed(1)} s</span>
							<button class="x" title="Leave this clip out of this reel" aria-label="Remove {l.clip.name}" onclick={() => spec.filter.excludeClipIds.push(l.clip.id)}>×</button>
						</div>
						{#if playing === l.clip.id}
							<!-- svelte-ignore a11y_media_has_caption -->
							<video class="inline" src="/media/proxy/{l.clip.sourceId}#t={l.inS},{l.outS}" autoplay controls></video>
						{/if}
					</li>
				{:else}
					<li class="empty soft">{data.total ? 'No clips match. Drop a chip or pick another session.' : 'No clips yet. Open a video in the Library and mark some.'}</li>
				{/each}
			</ol>

			{#if preview.removed.length}
				<p class="removed">
					<span class="faint">Left out</span>
					{#each preview.removed as c (c.id)}
						<button class="chip" title="Put it back" onclick={() => (spec.filter.excludeClipIds = spec.filter.excludeClipIds.filter((id) => id !== c.id))}>{c.name} ↺</button>
					{/each}
				</p>
			{/if}

			<div class="go">
				{#if reel}
					<button class="btn primary" disabled={sending || preview.lines.length === 0} onclick={render}>Re-render</button>
					<button class="btn" onclick={startNew}>New reel</button>
				{:else}
					<button class="btn primary" disabled={sending || preview.lines.length === 0} onclick={render}>Render</button>
				{/if}
			</div>
			{#if error}<p class="err">{error}</p>{/if}

			{#if reel}
				<div class="out" data-reel={reel.id} data-status={reel.status}>
					{#if reel.status === 'queued' || reel.status === 'rendering'}
						<p class="stage">{stage(reel)} <span class="mono faint">{Math.floor(reel.progress * 100)}%</span></p>
						<span class="bar"><span style:width="{reel.progress * 100}%"></span></span>
					{:else if reel.status === 'failed'}
						<p class="err" title={reel.error}>The render failed: {reel.error?.split('\n').at(-1)}</p>
					{:else if reel.status === 'ready'}
						<!-- svelte-ignore a11y_media_has_caption -->
						<video class="player" src="/media/reel/{reel.id}?v={reel.renderedAt}" controls autoplay={autoplay}></video>
						<p class="meta">
							<b>{reel.name}</b>
							<span class="faint mono">{formatLength(reel.durationS ?? 0)} · {count(reel.clips, 'clip')} · {fileOf(reel.path)}</span>
							<span class="spacer"></span>
							{#if changed}<span class="due">Changed since this render</span>{/if}
							<button class="btn small" onclick={() => reveal(reel)}>Reveal in Finder</button>
						</p>
					{/if}
				</div>
			{/if}
		</section>
	</div>

	<section class="reels">
		<h2>Reels <span class="faint">{reels.length}</span></h2>
		{#if reels.length}
			<table>
				<thead><tr><th>Name</th><th class="num">Clips</th><th class="num">Length</th><th>Rendered</th><th>Status</th><th></th></tr></thead>
				<tbody>
					{#each reels as r (r.id)}
						<tr class:on={r.id === current} data-reel-row={r.id}>
							<td><button class="link" onclick={() => open(r, false)}>{r.name}</button></td>
							<td class="num mono">{r.clips}</td>
							<td class="num mono">{r.durationS ? formatLength(r.durationS) : ''}</td>
							<td class="faint" title={r.renderedAt ? formatWhen(r.renderedAt) : ''}>{renderedOn(r.renderedAt)}</td>
							<td>
								{#if r.status === 'rendering' || r.status === 'queued'}
									<span class="bar small"><span style:width="{r.progress * 100}%"></span></span>
									<span class="mono faint">{r.status === 'queued' ? 'queued' : `${Math.floor(r.progress * 100)}%`}</span>
								{:else}
									<span class="status {r.status}" title={r.error ?? ''}>{r.status}</span>
								{/if}
							</td>
							<td class="actions">
								<button class="btn small" disabled={r.status !== 'ready'} onclick={() => open(r, true)}>Play</button>
								<button class="btn small" disabled={!r.path} onclick={() => reveal(r)}>Reveal</button>
								<button class="btn small danger" onclick={() => remove(r)}>Delete</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<p class="faint">No reels yet. Rendered reels are saved in the library’s reels folder.</p>
		{/if}
	</section>
</main>

<style>
	.page { max-width: 1320px; margin: 0 auto; padding: 20px 16px 64px; display: grid; gap: 22px; }
	.head { display: grid; gap: 4px; }
	h1 { font-size: 24px; font-weight: 700; }
	h2 { font-size: 13px; font-weight: 600; margin-bottom: 8px; }
	h2 .faint { font-weight: 400; margin-left: 4px; }

	.build { display: grid; grid-template-columns: 360px minmax(0, 1fr); gap: 24px; align-items: start; }
	.filter {
		grid-template-columns: minmax(0, 1fr);
		position: sticky;
		top: 12px;
		display: grid;
		gap: 18px;
		padding: 16px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
	}
	.chips { display: flex; flex-wrap: wrap; gap: 6px; }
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

	.settings { display: grid; gap: 10px; padding-top: 14px; border-top: 1px solid var(--line); }
	.row { display: flex; align-items: center; gap: 12px; }
	.row.top { align-items: start; }
	.row.top .label { line-height: 24px; }
	.label { width: 64px; font-size: 13px; color: var(--ink-soft); }
	.seg { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); }
	.seg button { height: 24px; padding: 0 10px; border: none; border-radius: 4px; background: none; color: var(--ink-soft); cursor: pointer; font-size: 12px; }
	.seg button:hover { color: var(--ink); }
	.seg button.on { background: var(--raised); color: var(--ink); }
	.stack { display: grid; gap: 6px; }
	.stepper { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; }
	.stepper button {
		width: 24px;
		height: 24px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius-sm);
		background: var(--raised);
		cursor: pointer;
	}
	.stepper button:disabled { opacity: 0.4; cursor: default; }
	.stepper b { min-width: 38px; text-align: center; font-weight: 600; color: var(--accent); }
	.side { width: 44px; }
	.help { font-size: 12px; }

	.result { display: grid; gap: 12px; min-width: 0; }
	.summary { display: flex; align-items: baseline; gap: 14px; }
	.total { font-size: 15px; color: var(--ink-soft); }
	.total b { font-size: 22px; color: var(--ink); }
	.total b:first-child { color: var(--clip); }
	.lines {
		display: grid;
		gap: 4px;
		max-height: 440px;
		overflow-y: auto;
		padding-right: 4px;
	}
	.lines li { border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--surface); }
	.line { display: flex; align-items: center; gap: 12px; padding: 4px 8px 4px 6px; }
	.n { width: 20px; text-align: right; color: var(--clip); font-size: 12px; }
	.thumb-btn { position: relative; padding: 0; border: none; background: none; cursor: pointer; border-radius: 4px; overflow: hidden; }
	.thumb-btn .play {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		font-size: 12px;
		color: white;
		background: rgb(0 0 0 / 35%);
		opacity: 0;
	}
	.thumb-btn:hover .play, li:has(.inline) .play { opacity: 1; }
	.text { flex: 1; min-width: 0; display: grid; }
	.name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.small { font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.len { font-size: 12px; color: var(--ink-soft); }
	.x { width: 24px; height: 24px; border: none; border-radius: var(--radius-sm); background: none; color: var(--ink-faint); font-size: 16px; cursor: pointer; }
	.x:hover { color: var(--danger); background: var(--raised); }
	.inline { display: block; width: 480px; max-width: calc(100% - 16px); margin: 0 8px 8px 40px; border-radius: 4px; background: black; }
	.empty { padding: 16px; }
	.removed { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; }
	.removed .chip { cursor: pointer; color: var(--ink-soft); }
	.removed .chip:hover { color: var(--ink); }

	.go { display: flex; gap: 8px; }
	.go .btn { height: 34px; padding: 0 18px; }
	.err { color: var(--danger); font-size: 13px; }
	.due { color: var(--accent); font-size: 12px; }

	.out { display: grid; gap: 8px; }
	.stage { font-size: 13px; }
	.bar { display: block; height: 6px; border-radius: 3px; background: var(--sunk); overflow: hidden; }
	.bar span { display: block; height: 100%; background: var(--accent); transition: width 0.3s; }
	.bar.small { display: inline-block; width: 80px; vertical-align: middle; margin-right: 6px; }
	.player { width: 100%; aspect-ratio: 16 / 9; border-radius: var(--radius-sm); background: black; }
	.meta { display: flex; align-items: baseline; gap: 12px; font-size: 13px; }
	.meta .mono { font-size: 12px; }
	.spacer { flex: 1; }

	.reels table { width: 100%; border-collapse: collapse; font-size: 13px; }
	.reels th { text-align: left; font-weight: 500; font-size: 11px; color: var(--ink-faint); text-transform: uppercase; letter-spacing: 0.06em; padding: 6px 10px; border-bottom: 1px solid var(--line); }
	.reels td { padding: 6px 10px; border-bottom: 1px solid var(--line); }
	.reels tr.on td { background: color-mix(in srgb, var(--accent) 8%, var(--surface)); }
	.reels tr.on td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
	.num, .reels th.num { text-align: right; }
	.link { padding: 0; border: none; background: none; font-weight: 600; cursor: pointer; text-align: left; }
	.link:hover { text-decoration: underline; }
	.actions { display: flex; gap: 6px; justify-content: flex-end; }
	.status.ready { color: var(--ok); }
	.status.failed { color: var(--danger); }
	.status.draft { color: var(--ink-faint); }
</style>
