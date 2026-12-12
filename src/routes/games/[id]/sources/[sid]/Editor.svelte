<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { assignLanes } from '$lib/clips';
	import Timeline from '$lib/components/Timeline.svelte';
	import { formatFps } from '$lib/format';
	import { isRange, markIn, markOut, NO_MARKS, nudge, type Marks } from '$lib/marks';
	import { Player } from '$lib/scrubber/player.svelte';
	import { formatTimecode, frameCount, frameStart, toFrame } from '$lib/timecode';
	import { transportLabel } from '$lib/transport';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const { fps, durationS } = untrack(() => data.source);
	const second = Math.round(fps);
	const player = new Player(fps, frameCount(durationS, fps));
	const source = $derived(data.source);

	let video = $state<HTMLVideoElement>();
	let marks = $state<Marks>(NO_MARKS);
	let notice = $state('');

	const position = $derived(data.sources.findIndex((s) => s.id === source.id));
	const prev = $derived(data.sources[position - 1]);
	const next = $derived(data.sources[position + 1]);

	const here = $derived(data.clips.filter((c) => c.sourceId === source.id));
	const bars = $derived.by(() => {
		const lanes = assignLanes(here);
		return here.map((c) => ({ id: c.id, in: toFrame(c.inS, fps), out: toFrame(c.outS, fps), lane: lanes.get(c.id) ?? 0 }));
	});
	const chapterOf = (sourceId: number) => data.sources.find((s) => s.id === sourceId);

	$effect(() => {
		if (!video) return;
		const detach = player.attach(video);
		const start = Number(page.url.searchParams.get('t'));
		if (start > 0) player.seek(toFrame(start, fps));
		return detach;
	});

	function say(text: string) {
		notice = text;
		setTimeout(() => {
			if (notice === text) notice = '';
		}, 2500);
	}

	async function save() {
		if (!isRange(marks)) {
			say(marks.in === null ? 'Mark an in (I) and an out (O) first' : 'Mark an out (O) first');
			return;
		}
		const res = await fetch('/api/clips', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ sourceId: source.id, inS: frameStart(marks.in, fps), outS: frameStart(marks.out, fps) })
		});
		if (!res.ok) {
			say(`Not saved: ${(await res.json().catch(() => null))?.message ?? res.status}`);
			return;
		}
		marks = NO_MARKS;
		say('Clip saved');
		await invalidateAll();
	}

	function nudgeMark(delta: number) {
		const result = nudge(marks, player.frame, delta, player.frames);
		marks = result.marks;
		if (result.moved) player.seek(result.marks[result.moved] ?? player.frame);
	}

	function openClip(clip: (typeof data.clips)[number]) {
		if (clip.sourceId === source.id) {
			player.seek(toFrame(clip.inS, fps));
			return;
		}
		goto(`/games/${data.game.id}/sources/${clip.sourceId}?t=${clip.inS}`);
	}

	const keys: Record<string, (e: KeyboardEvent) => void> = {
		' ': () => player.press('space'),
		j: (e) => e.repeat || player.press('j'),
		k: () => player.press('k'),
		l: (e) => e.repeat || player.press('l'),
		ArrowLeft: (e) => player.step(e.shiftKey ? -second : -1),
		ArrowRight: (e) => player.step(e.shiftKey ? second : 1),
		ArrowUp: () => player.step(10 * second),
		ArrowDown: () => player.step(-10 * second),
		i: () => (marks = markIn(marks, player.frame)),
		o: () => (marks = markOut(marks, player.frame, fps)),
		Enter: () => void save(),
		Escape: () => (marks = NO_MARKS),
		'[': () => nudgeMark(-1),
		']': () => nudgeMark(1)
	};

	function onkeydown(e: KeyboardEvent) {
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]')) return;
		const run = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
		if (!run) return;
		e.preventDefault();
		run(e);
	}
</script>

<svelte:window {onkeydown} />

<div class="editor" data-fps={fps}>
	<section class="main">
		<header class="bar">
			<a class="soft" href="/games/{data.game.id}">{data.game.name}</a>
			<span class="faint">/</span>
			<span class="mono">{source.fileName}</span>
			<span class="faint">recording {source.chapterGroup} · chapter {source.chapterIndex} · {formatFps(fps)} fps</span>
			<span class="spacer"></span>
			{#if prev}<a class="btn small" href="/games/{data.game.id}/sources/{prev.id}">‹ {prev.fileName}</a>{/if}
			{#if next}<a class="btn small" href="/games/{data.game.id}/sources/{next.id}">{next.fileName} ›</a>{/if}
		</header>

		{#if source.proxyStatus === 'ready'}
			<div class="stage">
				<!-- svelte-ignore a11y_media_has_caption -->
				<video bind:this={video} src="/media/proxy/{source.id}" preload="auto" playsinline disablepictureinpicture></video>
				{#if notice}<p class="notice">{notice}</p>{/if}
			</div>

			<div class="readout">
				<span class="tc mono" data-testid="timecode">{formatTimecode(player.shown, fps)}</span>
				<span class="mono soft" data-testid="frame">frame {player.shown} / {player.frames - 1}</span>
				<span class="mono transport" class:live={player.transport.kind !== 'paused'}>{transportLabel(player.transport)}</span>
				<span class="spacer"></span>
				<span class="mark mono" class:set={marks.in !== null}>IN {marks.in === null ? '--:--.--' : formatTimecode(marks.in, fps)}</span>
				<span class="mark mono" class:set={marks.out !== null}>OUT {marks.out === null ? '--:--.--' : formatTimecode(marks.out, fps)}</span>
				<span class="mono soft">{isRange(marks) ? `${((marks.out - marks.in) / fps).toFixed(2)}s` : ''}</span>
			</div>

			<Timeline
				{player}
				{durationS}
				sprite={data.sprite}
				{marks}
				{bars}
				selected={null}
				onselect={(id) => {
					const clip = data.clips.find((c) => c.id === id);
					if (clip) openClip(clip);
				}}
				onmark={(which, frame) => {
					marks = which === 'in' ? markIn(marks, frame) : markOut(marks, frame, fps);
				}}
			/>

			<ul class="legend">
				<li><kbd>Space</kbd> play/pause</li>
				<li><kbd>J</kbd><kbd>K</kbd><kbd>L</kbd> shuttle</li>
				<li><kbd>←</kbd><kbd>→</kbd> frame</li>
				<li><kbd>⇧</kbd>+<kbd>←</kbd><kbd>→</kbd> 1 s</li>
				<li><kbd>↓</kbd><kbd>↑</kbd> 10 s</li>
				<li><kbd>I</kbd><kbd>O</kbd> in/out</li>
				<li><kbd>[</kbd><kbd>]</kbd> nudge mark</li>
				<li><kbd>Enter</kbd> save clip</li>
				<li><kbd>Esc</kbd> clear</li>
			</ul>
		{:else}
			<div class="waiting">
				<p>The scrubbing proxy for this file is {source.proxyStatus}.</p>
				<p class="soft">Progress shows on the <a href="/">Library</a> page.</p>
			</div>
		{/if}
	</section>

	<aside class="panel">
		<h2>Clips <span class="faint">{data.clips.length}</span></h2>
		<ol class="clips">
			{#each data.clips as clip, i (clip.id)}
				{@const chapter = chapterOf(clip.sourceId)}
				<li class:here={clip.sourceId === source.id}>
					<button class="clip" onclick={() => openClip(clip)}>
						<span class="n mono">{i + 1}</span>
						<span class="mono">{formatTimecode(toFrame(clip.inS, chapter?.fps ?? fps), chapter?.fps ?? fps)}</span>
						<span class="faint mono">{(clip.outS - clip.inS).toFixed(1)}s</span>
						<span class="faint">ch {chapter?.chapterIndex}{chapter && chapter.chapterGroup !== source.chapterGroup ? ` · ${chapter.chapterGroup}` : ''}</span>
					</button>
				</li>
			{:else}
				<li class="empty soft">No clips yet. Mark an in and an out, then press Enter.</li>
			{/each}
		</ol>
	</aside>
</div>

<style>
	.editor {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		height: calc(100vh - 44px);
	}
	.main {
		display: flex;
		flex-direction: column;
		min-height: 0;
		padding: 0 12px 10px;
		gap: 8px;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 40px;
		flex: none;
		font-size: 13px;
	}
	.bar a { text-decoration: none; }
	.spacer { flex: 1; }
	.stage {
		position: relative;
		flex: 1;
		min-height: 0;
		background: #000;
		border-radius: var(--radius-sm);
		overflow: hidden;
	}
	video {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}
	.notice {
		position: absolute;
		left: 50%;
		bottom: 12px;
		translate: -50% 0;
		padding: 6px 12px;
		border-radius: var(--radius-sm);
		background: rgb(0 0 0 / 75%);
		font-size: 13px;
	}
	.readout {
		display: flex;
		align-items: baseline;
		gap: 14px;
		flex: none;
	}
	.tc { font-size: 26px; font-weight: 600; letter-spacing: 0.02em; }
	.transport { color: var(--ink-faint); }
	.transport.live { color: var(--accent); }
	.mark { color: var(--ink-faint); }
	.mark.set { color: var(--accent); }
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
		flex: none;
		font-size: 12px;
		color: var(--ink-soft);
	}
	.legend kbd { margin-right: 2px; }
	.waiting { margin: auto; text-align: center; }
	.panel {
		border-left: 1px solid var(--line);
		background: var(--surface);
		overflow-y: auto;
		padding: 12px;
	}
	h2 { font-size: 14px; margin-bottom: 8px; }
	.clips { display: grid; gap: 4px; }
	.clip {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 6px 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: var(--raised);
		text-align: left;
		cursor: pointer;
	}
	.here .clip { border-color: var(--line-strong); }
	.n { color: var(--clip); min-width: 18px; }
	.empty { font-size: 13px; padding: 8px 0; }
</style>
