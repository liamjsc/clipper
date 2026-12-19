<script lang="ts">
	import { applyAction, enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { fade } from 'svelte/transition';
	import { invalidateAll } from '$app/navigation';
	import { chipLabel, clipName, clipNumbers, clipTitle, firstName, playerNames } from '$lib/clips';
	import SessionName from '$lib/components/SessionName.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import type { ExportState } from '$lib/domain';
	import { OFFLINE_HINT } from '$lib/facts';
	import { formatBytes, formatFps } from '$lib/format';
	import { ProxyWatch } from '$lib/jobs.svelte';
	import { count } from '$lib/library';
	import { dateName, videoUrl } from '$lib/sessions';
	import { formatClock, formatTimecode, toFrame } from '$lib/timecode';

	let { data, form } = $props();

	const session = $derived(data.session);
	const videoOf = (id: number) => session.videos.find((v) => v.id === id)!;
	const numbers = $derived(clipNumbers(data.clips));
	const players = $derived(playerNames(data.clips.flatMap((c) => c.tags)));
	const names = $derived(new Map(data.clips.map((c) => [c.id, clipName(c.tags, numbers.get(c.id)!, players)])));
	const playerName = (p: { id: number; label: string }) => players.get(p.id) ?? firstName(p.label);

	const watch = new ProxyWatch(() => session.videos);

	let exact = $state(false);
	let picked = $state<number[]>([]);
	let live = $state(new Map<number, ExportState>());
	let progress = $state<{ id: number; fraction: number } | null>(null);
	const exported = $derived(new Map(data.exports.map((e) => [e.clipId, e])));
	const fileName = (path: string) => path.split('/').at(-1);
	const busy = $derived([...live.values()].some((s) => s.status === 'queued' || s.status === 'running'));
	/** An export is cut from the original, so a clip whose video is not on this disk can't be exported. */
	const offline = (clip: { sourceId: number }) => videoOf(clip.sourceId).state === 'offline';
	const exportable = $derived(data.clips.filter((c) => !offline(c)).length);
	const OFFLINE_EXPORT = 'The original isn’t on this disk. Put the file back anywhere under raw/ to export this clip.';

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
			body: JSON.stringify({ sessionId: session.id, clipIds, mode: exact ? 'encode' : 'copy' })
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

	const submit = (e: Event) => (e.currentTarget as HTMLElement).closest('form')?.requestSubmit();

	let said = $state<{ ok: true } | { ok: false; error: string } | null>(null);
	let saidTimer: ReturnType<typeof setTimeout> | undefined;
	/** enhance's update() without applyAction on success, which moves focus to the body and drops the rest of a typed date. */
	const saveDetails: SubmitFunction = () => async ({ result }) => {
		clearTimeout(saidTimer);
		if (result.type === 'success') {
			await invalidateAll();
			said = { ok: true };
			saidTimer = setTimeout(() => (said = null), 2000);
		} else if (result.type === 'failure') {
			said = { ok: false, error: String(result.data?.error ?? 'Not saved.') };
		} else {
			await applyAction(result);
		}
	};
</script>

<svelte:head><title>{session.name} · clipper</title></svelte:head>

<main class="page">
	{#if form?.error}<p class="banner">{form.error}</p>{/if}
	<a class="back soft" href="/">‹ Videos</a>
	<header class="head">
		<p class="label">{session.name === dateName(session.date) ? 'Session' : dateName(session.date)}{session.gym ? ` · ${session.gym}` : ''}</p>
		<h1><SessionName id={session.id} name={session.name} /></h1>
		<p class="counts">
			<span><b class="mono">{session.videos.length}</b> {session.videos.length === 1 ? 'video' : 'videos'}</span>
			<span><b class="mono green">{session.facts.clips}</b> {session.facts.clips === 1 ? 'clip' : 'clips'}</span>
			<span class:due={session.facts.untagged > 0}><b class="mono">{session.facts.untagged}</b> untagged</span>
			<span><b class="mono">{formatClock(session.durationS)}</b> of footage</span>
			<span><b class="mono">{formatClock(session.facts.markedS)}</b> in clips</span>
		</p>
		{#if session.facts.players.length}
			<ul class="tally" aria-label="Tagged players">
				{#each session.facts.players as p (p.id)}<li class="chip">{playerName(p)} <span class="mono">{p.count}</span></li>{/each}
				{#each session.facts.actions as a (a.id)}<li class="chip action">{a.label} <span class="mono">{a.count}</span></li>{/each}
			</ul>
		{/if}
	</header>

	<section>
		<h2>Details</h2>
		<form method="POST" action="?/save" use:enhance={saveDetails} class="details">
			<label class="stack">Date <input class="field" type="date" name="date" value={session.date} required onchange={submit} /></label>
			<label class="stack">
				Gym
				<select class="field" name="gymId" value={session.gymId ? String(session.gymId) : ''} onchange={submit}>
					<option value="">None</option>
					{#each data.gyms as g (g.id)}<option value={String(g.id)}>{g.name}</option>{/each}
				</select>
			</label>
			<label class="stack">Notes <input class="field" name="notes" value={session.notes ?? ''} placeholder="Who ran, the score, anything to remember" /></label>
			<button class="btn">Save</button>
			<span class="said" aria-live="polite">
				{#if said?.ok === false}<span class="err">{said.error}</span>{:else if said}<span class="ok" out:fade={{ duration: 400 }}>Saved</span>{/if}
			</span>
			<a class="hint" href="/players">Add gyms on Players</a>
		</form>
	</section>

	<section>
		<h2>Videos <span class="faint">{session.videos.length}</span></h2>
		<ul class="videos">
			{#each session.videos as v (v.id)}
				<li class="video {v.state}" class:playable={v.playable} data-source={v.id}>
					<Thumb id={v.id} sprite={v.sprite} height={72} dim={v.state !== 'ready' && v.state !== 'offline'} />
					<span class="text">
						{#if v.playable}
							<a class="filename mono" href={videoUrl(v.fileName)}>{v.fileName}</a>
						{:else}
							<span class="filename mono">{v.fileName}</span>
						{/if}
						<span class="facts">
							<b class:none={v.facts.clips === 0}>{count(v.facts.clips, 'clip')}</b>
							{#if v.facts.untagged}<span class="due">{v.facts.untagged} untagged</span>{/if}
							<span class="mono faint">{formatClock(v.durationS)} · {v.height}p {formatFps(v.fps)} · {formatBytes(v.sizeBytes)}</span>
						</span>
						{#if v.facts.players.length}
							<span class="players">
								{#each v.facts.players as p (p.id)}<span class="chip small">{playerName(p)} <span class="mono">{p.count}</span></span>{/each}
							</span>
						{/if}
					</span>
					<span class="status">
						{#if v.state === 'ready'}
							<span class="cue">Open ›</span>
						{:else if v.state === 'encoding'}
							<span class="bar"><span style:width="{watch.percent(v.id)}%"></span></span>
							<span class="mono">{watch.percent(v.id)}%</span>
						{:else if v.state === 'failed'}
							<form method="POST" action="/?/retryProxy" use:enhance>
								<input type="hidden" name="sourceId" value={v.id} />
								<span class="err" title={v.error}>failed</span>
								<button class="btn small">Retry</button>
							</form>
						{:else if v.state === 'offline'}
							<span class="soft" title={OFFLINE_HINT} data-offline>not on this disk</span>
						{:else if v.state === 'missing'}
							<span class="err" title="Its folder or file was removed from Footage.">missing</span>
						{:else}
							<span class="faint">queued</span>
						{/if}
					</span>
					<form method="POST" action="/?/moveSource" use:enhance class="move">
						<input type="hidden" name="sourceId" value={v.id} />
						<select class="field small" name="sessionId" value={String(session.id)} onchange={submit} aria-label="Move to session">
							{#each data.sessions as g (g.id)}<option value={String(g.id)}>{g.id === session.id ? 'In this session' : `Move to ${g.name}`}</option>{/each}
							<option value="new">Move to a new session</option>
						</select>
					</form>
				</li>
			{/each}
		</ul>
	</section>

	<section>
		<div class="clips-head">
			<h2>Clips <span class="faint">{data.clips.length}</span></h2>
			<span class="spacer"></span>
			{#if data.clips.length}<a class="btn" href="/highlights?session={session.id}" data-highlights={session.id}>Highlights</a>{/if}
			<label class="toggle" title="Re-encode for frame-accurate cuts. Copy is fast but may start up to a keyframe early.">
				<input type="checkbox" bind:checked={exact} /> Exact
			</label>
			<button class="btn" disabled={picked.length === 0} onclick={() => startExport(picked)}>Export selected ({picked.length})</button>
			<button
				class="btn primary"
				disabled={exportable === 0}
				title={exportable < data.clips.length ? 'Leaves out the clips whose original isn’t on this disk.' : undefined}
				onclick={() => startExport()}>Export all</button
			>
		</div>
		<p class="faint folder mono">{data.folder}</p>
		<ol class="clips">
			{#each data.clips as clip (clip.id)}
				{@const v = videoOf(clip.sourceId)}
				{@const done = exported.get(clip.id)}
				{@const state = live.get(clip.id)}
				{@const away = offline(clip)}
				<li data-clip-row={clip.id}>
					<input type="checkbox" bind:group={picked} value={clip.id} aria-label="Select {names.get(clip.id)}" disabled={away} title={away ? OFFLINE_EXPORT : undefined} />
					<span class="n mono">{numbers.get(clip.id)}</span>
					<a class="name" href={videoUrl(v.fileName, clip.id)}>{clipTitle(clip.tags, numbers.get(clip.id)!, players)}</a>
					<span class="chips">
						{#each clip.tags as tag (tag.id)}<span class="chip">{chipLabel(tag, players)}</span>{:else}<span class="faint">Untagged</span>{/each}
					</span>
					<span class="faint mono"><a class="file-link" href={videoUrl(v.fileName, clip.id)}>{v.fileName}</a> {formatTimecode(toFrame(clip.inS, v.fps), v.fps)} → {formatTimecode(toFrame(clip.outS, v.fps), v.fps)}</span>
					<span class="faint">{(clip.outS - clip.inS).toFixed(1)}s</span>
					<span class="spacer"></span>
					<span class="export" data-export-status={state?.status ?? (done ? 'done' : '')}>
						{#if state && state.status !== 'done'}
							<span class:err={state.status === 'failed'} title={state.error}>{status(clip.id)}</span>
						{:else if done}
							<span class="ok" title={done.path}>✓ {done.mode === 'copy' ? 'copy' : 'exact'}</span>
							<span class="faint mono file">{fileName(done.path)}</span>
							<button class="btn small" onclick={() => reveal(done.id)}>Reveal in Finder</button>
						{:else if away}
							<span class="soft" title={OFFLINE_EXPORT} data-offline>original offline</span>
						{/if}
					</span>
				</li>
			{:else}
				<li class="soft">No clips yet. Open a video above to mark some.</li>
			{/each}
		</ol>
	</section>
</main>

<style>
	.page { max-width: 1100px; margin: 0 auto; padding: 20px 16px 64px; display: grid; gap: 22px; }
	.back { font-size: 13px; text-decoration: none; width: max-content; }
	.back:hover { color: var(--ink); }
	.head { display: grid; gap: 8px; }
	h1 { font-size: 28px; font-weight: 700; }
	h2 { font-size: 15px; margin-bottom: 10px; }
	.counts { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 13px; color: var(--ink-soft); }
	.counts b { font-size: 15px; color: var(--ink); }
	.counts b.green { color: var(--clip); }
	.counts .due b { color: var(--accent); }
	.tally { display: flex; flex-wrap: wrap; gap: 6px; }
	.tally .chip .mono, .players .chip .mono { color: var(--ink-faint); font-size: 11px; }
	.tally .action { background: transparent; }

	.videos { display: grid; gap: 8px; }
	.video {
		position: relative;
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 8px 12px 8px 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
	}
	.video :global(.thumb) { border-radius: 5px; }
	.video.playable:has(.filename:hover) { background: var(--raised); border-color: var(--line-strong); box-shadow: inset 3px 0 0 var(--accent); }
	.video.offline { opacity: 0.45; }
	.video:has(.filename:focus-visible) { outline: 2px solid var(--accent); outline-offset: 1px; }
	.text { flex: 1; min-width: 0; display: grid; gap: 4px; }
	.filename { font-size: 14px; text-decoration: none; outline: none; }
	.video:not(.playable) .filename { color: var(--ink-soft); }
	.filename::after { content: ''; position: absolute; inset: 0; }
	.facts { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 13px; align-items: baseline; }
	.facts b { color: var(--clip); font-weight: 600; }
	.facts b.none { color: var(--ink-faint); font-weight: 400; }
	.facts .mono { font-size: 12px; }
	.due { color: var(--accent); }
	.players { display: flex; flex-wrap: wrap; gap: 4px; }
	.status { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 110px; font-size: 12px; }
	.status form { display: flex; gap: 6px; align-items: center; }
	.cue { color: var(--ink-soft); font-size: 13px; }
	.video.playable:has(.filename:hover) .cue { color: var(--accent); }
	.move { position: relative; flex: none; }
	.move select { width: 170px; color: var(--ink-soft); }
	.bar { display: inline-block; width: 80px; height: 6px; border-radius: 3px; background: var(--sunk); overflow: hidden; }
	.bar span { display: block; height: 100%; background: var(--accent); }
	.err { color: var(--danger); }

	.details {
		display: grid;
		grid-template-columns: 160px 200px minmax(0, 1fr) auto minmax(48px, max-content);
		align-items: end;
		gap: 6px 12px;
		padding: 14px 16px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
	}
	.details .btn { height: 36px; }
	.said { display: flex; align-items: center; height: 36px; font-size: 13px; white-space: nowrap; }
	.hint { grid-column: 2; font-size: 12px; color: var(--ink-faint); text-decoration: none; }
	.hint:hover { color: var(--ink-soft); text-decoration: underline; }
	.ok { color: var(--ok); align-self: center; font-size: 13px; }

	.clips, .clips li { display: grid; gap: 6px; }
	.clips li { display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap; padding: 6px 8px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--surface); }
	.n { color: var(--clip); min-width: 20px; }
	.name { font-weight: 600; text-decoration: none; }
	.name:hover { text-decoration: underline; }
	.clips-head { display: flex; align-items: center; gap: 10px; }
	.clips-head h2 { margin: 0; }
	.spacer { flex: 1; }
	.toggle { display: flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }
	.folder { font-size: 12px; margin: 4px 0 8px; }
	.export { display: flex; align-items: center; gap: 8px; font-size: 12px; }
	.file { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.chips { display: flex; gap: 4px; flex-wrap: wrap; }
</style>
