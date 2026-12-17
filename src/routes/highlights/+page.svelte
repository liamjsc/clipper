<script lang="ts">
	import { beforeNavigate, invalidateAll, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import LinePanel from '$lib/components/LinePanel.svelte';
	import ReelPlayer from '$lib/components/ReelPlayer.svelte';
	import ReelTimeline from '$lib/components/ReelTimeline.svelte';
	import { chipLabel, playerNames } from '$lib/clips';
	import { DraftLines } from '$lib/draft.svelte';
	import Thumb from '$lib/components/Thumb.svelte';
	import { REEL_AUDIO, REEL_ORDERS, YOUTUBE_PRIVACY, type ReelAudio, type ReelOrder, type YouTubePrivacy } from '$lib/domain';
	import { formatLength, formatWhen } from '$lib/format';
	import { count } from '$lib/library';
	import { ORIGINAL_UNDER_MUSIC, PAD_MAX_S, PAD_STEP_S, paddedSpan, reelSpecOf, sameSpec, TITLE_LENGTHS, type ReelFilter, type ReelSpec } from '$lib/reels';
	import { ReelPlayback, type PlayLine } from '$lib/reelplayer.svelte';
	import type { LiveReel, OpenReel } from '$lib/server/reels';
	import { sessionLabel, shortDate, videoUrl } from '$lib/sessions';
	import { TagFlow, type Tone } from '$lib/tagflow.svelte';
	import { formatTimecode, frameContaining, frameStart, toFrame } from '$lib/timecode';
	import { lineAt, removeLine, timelineDuration, trimLine } from '$lib/timeline';
	import { youtubeUrl, type VideoMeta } from '$lib/youtube';

	let { data } = $props();

	const first = untrack(() => data);
	let spec = $state<ReelSpec>(structuredClone(first.spec));
	let name = $state(first.name);
	let current = $state<number | null>(first.current);
	/** The reel the player and timeline show, with its lines as last loaded, and its lines as the timeline edits them. */
	let opened = $state.raw<OpenReel | null>(first.open);
	let draft = $state.raw<DraftLines | null>(first.open ? new DraftLines(first.open) : null);
	let preview = $state.raw(first.preview);
	let reels = $state.raw<LiveReel[]>(first.reels);
	let playing = $state<number | null>(null);
	let autoplay = $state(false);
	let error = $state('');
	let sending = $state(false);
	let songs = $state.raw<string[]>(first.songs);
	let songNote = $state('');
	let adding = $state(false);
	let listening = $state(false);
	let player = $state<HTMLAudioElement>();
	let songInput = $state<HTMLInputElement>();
	let dialog = $state<HTMLDialogElement>();
	/** The reel the Upload dialog is for, and what it will ask YouTube for. */
	let toUpload = $state<{ reel: LiveReel; meta: VideoMeta } | null>(null);
	let uploadError = $state('');

	/** A load for the reel already open, as after a tag write, refreshes the lists and leaves the edits alone. */
	$effect(() => {
		const d = data;
		untrack(() => {
			reels = d.reels;
			songs = d.songs;
			if (d.current === current && d.open?.id === opened?.id) return;
			spec = structuredClone(d.spec);
			name = d.name;
			current = d.current;
			preview = d.preview;
			show(d.open);
		});
	});

	function show(reel: OpenReel | null) {
		opened = reel;
		if (reel?.id !== draft?.reelId) draft = reel ? new DraftLines(reel) : null;
	}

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

	const clipsById = $derived(new Map(data.clips.map((c) => [c.id, c])));
	const playback = new ReelPlayback();
	const playLines = $derived(
		(draft?.settled ?? []).flatMap((l): PlayLine[] => {
			const c = clipsById.get(l.clipId);
			return c ? [{ ...l, sourceId: c.sourceId, fps: c.sourceFps }] : [];
		})
	);
	$effect(() => playback.load(playLines, opened?.titleS ?? 0));

	async function openReel(id: number | null) {
		if (id === null) {
			show(null);
			return;
		}
		const res = await fetch(`/api/reels/${id}`);
		if (res.ok) show(await res.json());
	}

	beforeNavigate(() => void draft?.flush());

	let strip = $state<HTMLElement>();
	const titleS = $derived(opened?.titleS ?? 0);
	const selectedLine = $derived(draft?.lines.find((l) => l.clipId === draft?.selected) ?? null);
	const selectedClip = $derived(selectedLine ? clipsById.get(selectedLine.clipId) : undefined);
	const names = $derived(playerNames(data.clips.flatMap((c) => c.tagRows)));

	/** What the line panel's status line says: the tag step's prompt, or the last message. */
	let lineNote = $state.raw<{ text: string; tone: Tone } | null>(null);
	$effect(() => {
		void draft?.selected;
		lineNote = null;
	});

	const tagFlow = new TagFlow({
		actions: () => data.actions,
		players: () => data.players,
		recent: () => data.recent,
		target: () => (draft?.editable ? draft.selected : null),
		tags: () => data.clips.flatMap((c) => c.tagRows),
		refresh: invalidateAll,
		commit: (label, server) => draft?.recordRequests(label, server, invalidateAll),
		undo: () => void stepHistory('undo'),
		clipLabel: (clipId) => clipsById.get(clipId)?.name ?? 'the clip',
		say: (text, tone = 'info') => (lineNote = { text, tone }),
		wrote: () => {},
		failed: (e) => (lineNote = { text: `Not saved: ${e instanceof TypeError ? "can't reach clipper's server" : (e as Error).message}`, tone: 'error' }),
		tagged: (clipId) => (lineNote = { text: `Tagged: ${clipsById.get(clipId)?.name}. Another action key adds a tag.`, tone: 'info' })
	});

	/** When a tag step ends, the keys go back to the timeline. */
	let tagging = false;
	$effect(() => {
		const idle = tagFlow.step.kind === 'idle';
		if (idle && tagging && document.activeElement === document.body) strip?.focus({ preventScroll: true });
		tagging = !idle;
	});

	async function stepHistory(direction: 'undo' | 'redo') {
		if (!draft) return;
		if (direction === 'undo' && tagFlow.pendingAction) {
			const { label } = tagFlow.pendingAction;
			tagFlow.cancel();
			lineNote = { text: `Cancelled ${label}. Nothing was saved.`, tone: 'info' };
			return;
		}
		const text = await draft.step(direction);
		lineNote = { text, tone: text.startsWith('Could not') ? 'error' : text.startsWith('Nothing') ? 'hint' : 'info' };
	}

	/** `[` and `]`: the selected line's start or end to the frame under the playhead, when the playhead is in that line. */
	function endAtPlayhead(side: 'in' | 'out') {
		if (!draft || !selectedLine || !selectedClip) return;
		const lines = draft.lines;
		const place = lineAt(lines, playback.t, titleS);
		if (place?.kind !== 'line' || lines[place.index].clipId !== selectedLine.clipId) {
			lineNote = { text: 'Move the playhead into the selected line first.', tone: 'hint' };
			return;
		}
		const fps = selectedClip.sourceFps;
		const frame = frameContaining(selectedLine.inS + place.offsetS, fps);
		const next = trimLine(selectedLine, side, frameStart(side === 'in' ? frame : frame + 1, fps), { durationS: selectedClip.sourceDurationS, fps });
		draft.set(`set the ${side === 'in' ? 'start' : 'end'} to the playhead`, lines.map((l) => (l.clipId === next.clipId ? next : l)));
	}

	const timelineKeys: Record<string, (e: KeyboardEvent) => void> = {
		' ': (e) => e.repeat || playback.toggle(),
		ArrowLeft: (e) => (e.shiftKey ? playback.seek(playback.t - 1) : playback.step(-1)),
		ArrowRight: (e) => (e.shiftKey ? playback.seek(playback.t + 1) : playback.step(1)),
		'[': () => endAtPlayhead('in'),
		']': () => endAtPlayhead('out'),
		Delete: () => draft?.selected != null && draft.set('remove a line', removeLine(draft.lines, draft.index)),
		Backspace: () => draft?.selected != null && draft.set('remove a line', removeLine(draft.lines, draft.index)),
		Escape: () => draft && (draft.selected = null)
	};

	/**
	 * Keys while the timeline or its panel has focus. With a line selected and no name field open,
	 * an action key starts tagging its clip. The name field keeps its own keys.
	 */
	function timelineKey(e: KeyboardEvent) {
		if (!draft || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
		if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			if (draft.editable) void stepHistory(e.shiftKey ? 'redo' : 'undo');
			return;
		}
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
		const action = draft.editable && draft.selected !== null ? data.actions.find((a) => a.key === key) : undefined;
		if (action) {
			e.preventDefault();
			if (!e.repeat) tagFlow.feed({ kind: 'action', actionId: action.id });
			return;
		}
		const run = timelineKeys[key];
		if (!run || (!draft.editable && key !== ' ' && key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Escape')) return;
		e.preventDefault();
		run(e);
	}

	function onkeydown(e: KeyboardEvent) {
		const el = e.target as HTMLElement;
		if (e.defaultPrevented || el.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.key === ' ' && opened) {
			e.preventDefault();
			playback.toggle();
		}
	}

	const busy = $derived(reels.some((r) => r.status === 'queued' || r.status === 'rendering' || r.upload?.status === 'queued' || r.upload?.status === 'uploading'));
	const connected = $derived(data.youtube.kind === 'connected');
	const reel = $derived(reels.find((r) => r.id === current) ?? null);
	const ownPadding = $derived(data.actions.filter((a) => a.padBeforeS !== null || a.padAfterS !== null).map((a) => a.label));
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

	/** Picks a song, or none. A first song puts the clips' sound under it, and none turns both back up. */
	function pickSong(song: string | null) {
		player?.pause();
		if (song && !spec.musicPath) spec.originalGain = ORIGINAL_UNDER_MUSIC;
		if (!song) {
			spec.musicGain = 1;
			spec.originalGain = 1;
		}
		spec.musicPath = song;
	}

	async function addSong(file: File | undefined) {
		if (!file) return;
		adding = true;
		songNote = `Adding ${file.name}…`;
		const res = await fetch(`/api/music?${new URLSearchParams({ name: file.name, size: String(file.size) })}`, {
			method: 'POST',
			headers: { 'content-type': 'application/octet-stream' },
			body: file
		}).catch(() => null);
		adding = false;
		if (!res?.ok) {
			songNote = res ? ((await res.json().catch(() => null))?.message ?? `Not added (${res.status})`) : "Can't reach clipper's server.";
			return;
		}
		const added: { name: string; songs: string[] } = await res.json();
		songs = added.songs;
		pickSong(added.name);
		songNote = `Added ${added.name} to the music folder.`;
	}

	function listen() {
		if (!player) return;
		if (player.paused) {
			player.volume = spec.musicGain;
			void player.play();
		} else player.pause();
	}

	const percent = (g: number) => `${Math.round(g * 100)}%`;

	function setUrl(id: number | null) {
		const url = new URL(page.url);
		url.search = id === null ? '' : `?reel=${id}`;
		replaceState(url, {});
	}

	async function render() {
		error = '';
		sending = true;
		const made = await fetch('/api/reels', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ name, ...spec })
		});
		const res = made.ok ? await fetch(`/api/reels/${(await made.clone().json()).id}/render`, { method: 'POST' }) : made;
		sending = false;
		if (!res.ok) {
			error = (await res.json().catch(() => null))?.message ?? `Render failed (${res.status})`;
			return;
		}
		current = (await res.json()).id;
		autoplay = true;
		setUrl(current);
		await openReel(current);
		await poll();
	}

	function open(r: LiveReel, play: boolean) {
		current = r.id;
		name = r.name;
		spec = reelSpecOf(r);
		autoplay = play;
		error = '';
		setUrl(r.id);
		void openReel(r.id);
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	function startNew() {
		current = null;
		opened = null;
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

	async function openUpload(r: LiveReel) {
		uploadError = '';
		const res = await fetch(`/api/reels/${r.id}/youtube`);
		if (!res.ok) return;
		toUpload = { reel: r, meta: await res.json() };
		dialog?.showModal();
	}

	async function upload(e: SubmitEvent) {
		e.preventDefault();
		if (!toUpload) return;
		sending = true;
		const res = await fetch(`/api/reels/${toUpload.reel.id}/youtube`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(toUpload.meta)
		}).catch(() => null);
		sending = false;
		if (!res?.ok) {
			uploadError = res ? ((await res.json().catch(() => null))?.message ?? `Upload failed (${res.status})`) : "Can't reach clipper's server.";
			return;
		}
		dialog?.close();
		await poll();
	}

	const PRIVACY_LABELS: Record<YouTubePrivacy, string> = { private: 'Private', unlisted: 'Unlisted', public: 'Public' };
	const sendingUp = (r: LiveReel) => r.upload?.status === 'queued' || r.upload?.status === 'uploading';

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
<svelte:window {onkeydown} />

<main class="page">
	<h1>Highlights</h1>

	<section class="panel filters" aria-label="Filters">
		<h2 class="eyebrow">Filters</h2>
		<div class="groups">
			<div class="group">
				<h3>Session <span class="faint">{spec.filter.sessionIds.length ? '' : 'all'}</span></h3>
				<div class="chips">
					{#each data.sessions as s (s.id)}
						<button class="fchip" class:on={spec.filter.sessionIds.includes(s.id)} onclick={() => pick('sessionIds', s.id)} data-session={s.id} title={s.name}>
							{sessionLabel(s)} <span class="mono">{s.clips}</span>
						</button>
					{/each}
				</div>
			</div>
			<div class="group">
				<h3>Player <span class="faint">{spec.filter.playerIds.length ? '' : 'anyone'}</span></h3>
				<div class="chips">
					{#each data.players as p (p.id)}
						<button class="fchip" class:on={spec.filter.playerIds.includes(p.id)} onclick={() => pick('playerIds', p.id)} data-player={p.id} title={p.name}>
							{p.first} <span class="mono">{p.clips}</span>
						</button>
					{/each}
				</div>
			</div>
			<div class="group">
				<h3>Play type <span class="faint">{spec.filter.actionKeys.length ? '' : 'any'}</span></h3>
				<div class="chips">
					{#each data.actions as a (a.key)}
						<button class="fchip" class:on={spec.filter.actionKeys.includes(a.key)} onclick={() => pick('actionKeys', a.key)} data-action={a.key}>
							{a.label} <span class="mono">{a.clips}</span>
						</button>
					{/each}
				</div>
			</div>
		</div>
	</section>

	{#if opened}
		<section class="preview" aria-label="Preview">
			<ReelPlayer player={playback} name={opened.name || preview.name} muted={opened.audio === 'none'} note={opened.musicPath ? 'Music plays in the rendered reel' : ''} />
		</section>
	{/if}

	{#if opened && draft}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<section class="timeline" aria-label="Timeline" onkeydown={timelineKey} data-timeline>
			<div class="tl-head">
				<h2>Timeline</h2>
				<span class="mono faint" data-length>{count(draft.lines.length, 'line')} · {formatLength(timelineDuration(draft.lines, titleS))}</span>
				{#if draft.saving}<span class="saving" data-saving title="Saving the timeline">● Saving</span>{/if}
				{#if !draft.editable}<span class="faint">Rendered, so it no longer changes</span>{/if}
			</div>
			{#if draft.lost}
				<p class="lost" data-lost>{draft.lost === 1 ? 'A line left' : `${draft.lost} lines left`} this timeline because {draft.lost === 1 ? 'its clip was' : 'their clips were'} deleted.</p>
			{/if}
			{#if draft.error}<p class="err">{draft.error}</p>{/if}
			<ReelTimeline {draft} clips={clipsById} {titleS} {playback} bind:strip />
			{#if selectedLine && selectedClip}
				<LinePanel
					{draft}
					line={selectedLine}
					clip={{ name: selectedClip.name, sourceFps: selectedClip.sourceFps, sourceDurationS: selectedClip.sourceDurationS, tags: selectedClip.tagRows }}
					padded={paddedSpan(selectedClip, opened)}
					href={videoUrl(selectedClip.fileName, selectedClip.id)}
					flow={tagFlow}
					actions={data.actions}
					chip={(tag) => chipLabel(tag, names)}
					status={tagFlow.prompt ?? lineNote}
				/>
			{/if}
		</section>
	{/if}

	<section class="result" aria-label="Clips in the reel">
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
							<span class="faint mono small"
								>{shortDate(l.clip.sessionDate)} · <a class="file-link" href={videoUrl(l.clip.fileName, l.clip.id)}>{l.clip.fileName}</a> · {span(l)}</span
							>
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
				<li class="empty soft">{data.total ? 'No clips match. Drop a chip or pick another session.' : 'No clips yet. Open a video and mark some.'}</li>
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
	</section>

	<section class="panel options" aria-label="Options">
		<h2 class="eyebrow">Options</h2>
		<div class="strip">
			<div class="opt">
				<span class="label">Order</span>
				<div class="seg" role="group" aria-label="Order">
					{#each REEL_ORDERS as o (o)}<button class:on={spec.order === o} onclick={() => (spec.order = o)}>{ORDER_LABELS[o]}</button>{/each}
				</div>
			</div>
			<div class="opt">
				<span class="label">Padding</span>
				<div class="steppers">
					{#each PADS as [key, label] (key)}
						<span class="stepper" data-pad={key}>
							<span class="faint">{label}</span>
							<button aria-label="{label} less" disabled={spec[key] <= 0} onclick={() => (spec[key] = step(spec[key], -PAD_STEP_S))}>−</button>
							<b class="mono">{spec[key].toFixed(1)} s</b>
							<button aria-label="{label} more" disabled={spec[key] >= PAD_MAX_S} onclick={() => (spec[key] = step(spec[key], PAD_STEP_S))}>+</button>
						</span>
					{/each}
				</div>
				<p class="help faint">
					Room before and after each clip, for the cut and the music.
					{#if ownPadding.length}Actions with their own padding ({ownPadding.join(', ')}) keep it.{/if}
				</p>
			</div>
			<div class="opt">
				<span class="label">Audio</span>
				<div class="seg" role="group" aria-label="Audio">
					{#each REEL_AUDIO as a (a)}<button class:on={spec.audio === a} onclick={() => (spec.audio = a)}>{AUDIO_LABELS[a]}</button>{/each}
				</div>
			</div>
			<div class="opt">
				<span class="label">Title</span>
				<span class="stepper" data-title>
					<span class="faint">Hold</span>
					<button aria-label="Shorter title" disabled={titleAt(-1) === undefined} onclick={() => (spec.titleS = titleAt(-1) ?? spec.titleS)}>−</button>
					<b class="mono">{spec.titleS ? `${spec.titleS.toFixed(1)} s` : 'Off'}</b>
					<button aria-label="Longer title" disabled={titleAt(1) === undefined} onclick={() => (spec.titleS = titleAt(1) ?? spec.titleS)}>+</button>
				</span>
				<p class="help faint">The name shows over clip 1’s first frame.</p>
			</div>
			<div
				class="opt music"
				role="group"
				aria-label="Music"
				ondragover={(e) => e.preventDefault()}
				ondrop={(e) => {
					e.preventDefault();
					void addSong(e.dataTransfer?.files[0]);
				}}
			>
				<span class="label">Music</span>
				<div class="song">
					<select class="field" value={spec.musicPath ?? ''} onchange={(e) => pickSong(e.currentTarget.value || null)} aria-label="Song">
						<option value="">None</option>
						{#each songs as song (song)}<option value={song}>{song}</option>{/each}
					</select>
					<button class="btn small" disabled={!spec.musicPath} onclick={listen} aria-label="Preview the song">{listening ? '■' : '▶'}</button>
					<button class="btn small" disabled={adding} onclick={() => songInput?.click()}>Add a song</button>
					<input type="file" hidden accept=".mp3,.m4a,.wav,.aac" bind:this={songInput} onchange={(e) => addSong(e.currentTarget.files?.[0])} />
				</div>
				{#if spec.musicPath}
					<audio bind:this={player} src="/media/music/{encodeURIComponent(spec.musicPath)}" onplay={() => (listening = true)} onpause={() => (listening = false)}></audio>
					<label class="slider">
						<span class="faint">Music</span>
						<input type="range" min="0" max="1" step="0.05" bind:value={spec.musicGain} oninput={() => player && (player.volume = spec.musicGain)} />
						<b class="mono">{percent(spec.musicGain)}</b>
					</label>
					<label class="slider" title={spec.audio === 'none' ? 'Audio is None, so the clips have no sound' : ''}>
						<span class="faint">Original</span>
						<input type="range" min="0" max="1" step="0.05" bind:value={spec.originalGain} disabled={spec.audio === 'none'} />
						<b class="mono">{spec.audio === 'none' ? 'off' : percent(spec.originalGain)}</b>
					</label>
				{/if}
				<p class="help faint" data-song-note>{songNote || 'Drop a song here. It loops if short and fades out at the end.'}</p>
			</div>
		</div>

		<div class="go">
			<label class="name-field">
				<span class="label">Name</span>
				<input class="field" bind:value={name} placeholder={preview.name} aria-label="Name" title="The reel’s opening title, file name, and YouTube title" />
			</label>
			<button class="btn primary" disabled={sending || preview.lines.length === 0} onclick={render}>Render</button>
			{#if reel}<button class="btn" onclick={startNew}>New reel</button>{/if}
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

	<section class="reels">
		<h2>Reels <span class="faint">{reels.length}</span></h2>
		{#if reels.length && !connected}
			<p class="faint youtube-off">To upload reels to YouTube, connect it in <a href="/settings#youtube">Settings</a>.</p>
		{/if}
		{#if reels.length}
			<table>
				<thead><tr><th>Name</th><th class="num">Clips</th><th class="num">Length</th><th>Rendered</th><th>Status</th><th>YouTube</th><th></th></tr></thead>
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
							<td class="yt" data-youtube={r.upload?.status ?? (r.youtubeId ? 'uploaded' : 'none')}>
								{#if r.upload?.status === 'queued' || r.upload?.status === 'uploading'}
									<span class="bar small"><span style:width="{r.upload.fraction * 100}%"></span></span>
									<span class="mono faint">{r.upload.status === 'queued' ? 'waiting' : `${Math.floor(r.upload.fraction * 100)}%`}</span>
								{:else if r.upload?.status === 'failed'}
									<span class="status failed">upload failed</span>
								{:else if r.youtubeId}
									<a href={youtubeUrl(r.youtubeId)} target="_blank" rel="noreferrer" class="mono">youtu.be/{r.youtubeId}</a>
									<span class="faint">Uploaded {renderedOn(r.youtubeUploadedAt)} · {r.youtubePrivacy}</span>
								{/if}
							</td>
							<td>
								<div class="actions">
									<button class="btn small" disabled={r.status !== 'ready'} onclick={() => open(r, true)}>Play</button>
									<button class="btn small" disabled={!r.path} onclick={() => reveal(r)}>Reveal</button>
									<button
										class="btn small"
										disabled={r.status !== 'ready' || !r.path || !connected || sendingUp(r)}
										title={connected ? '' : 'Connect YouTube in Settings first'}
										onclick={() => openUpload(r)}>Upload to YouTube</button
									>
									<button class="btn small danger" onclick={() => remove(r)}>Delete</button>
								</div>
							</td>
						</tr>
						{#if r.upload?.status === 'failed'}
							<tr class="note"><td colspan="7" class="err">Upload failed: {r.upload.error} The reel’s file is still in the reels folder.</td></tr>
						{:else if r.upload?.status === 'done' && r.upload.got !== r.upload.asked}
							<tr class="note">
								<td colspan="7">
									You asked for {r.upload.asked}, and YouTube set it to {r.upload.got}. YouTube keeps uploads from an unverified Google Cloud project private
									until Google reviews the project. Change it in YouTube Studio.
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		{:else}
			<p class="faint">No reels yet. Rendered reels are saved in the library’s reels folder.</p>
		{/if}
	</section>
</main>

<dialog bind:this={dialog} class="upload" aria-label="Upload to YouTube" onclose={() => (toUpload = null)}>
	{#if toUpload}
		<form onsubmit={upload}>
			<h2>Upload to YouTube</h2>
			<p class="faint">
				{[fileOf(toUpload.reel.path), formatLength(toUpload.reel.durationS ?? 0), data.youtube.kind === 'connected' && `to ${data.youtube.channel}`].filter(Boolean).join(' · ')}
			</p>
			<label class="field-label">
				Title
				<input class="field" bind:value={toUpload.meta.title} maxlength="100" required />
			</label>
			<label class="field-label">
				Description
				<textarea class="field" rows="5" bind:value={toUpload.meta.description}></textarea>
			</label>
			<div class="row">
				<span class="label">Privacy</span>
				<div class="seg" role="group" aria-label="Privacy">
					{#each YOUTUBE_PRIVACY as p (p)}
						<button type="button" class:on={toUpload.meta.privacy === p} onclick={() => toUpload && (toUpload.meta.privacy = p)}>{PRIVACY_LABELS[p]}</button>
					{/each}
				</div>
			</div>
			<p class="help faint">
				YouTube keeps uploads from an unverified Google Cloud project private until Google reviews the project. clipper asks for the privacy you pick
				and shows what YouTube set. If it comes back private, change it in YouTube Studio.
			</p>
			{#if uploadError}<p class="err">{uploadError}</p>{/if}
			<div class="buttons">
				<button type="button" class="btn" onclick={() => dialog?.close()}>Cancel</button>
				<button type="submit" class="btn primary" disabled={sending}>Upload</button>
			</div>
		</form>
	{/if}
</dialog>

<style>
	.page { max-width: 1320px; margin: 0 auto; padding: 20px 16px 64px; display: grid; gap: 18px; }
	h1 { font-size: 24px; font-weight: 700; }
	h2 { font-size: 13px; font-weight: 600; margin-bottom: 8px; }
	h2 .faint { font-weight: 400; margin-left: 4px; }
	.panel { display: grid; gap: 12px; padding: 14px 16px 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
	.eyebrow { margin: 0; font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-faint); }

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
	.fchip.on { border-color: var(--clip); background: var(--clip-soft); color: var(--ink); }
	.fchip.on .mono { color: var(--clip); }

	.preview { max-width: 960px; }
	.timeline { display: grid; gap: 8px; min-width: 0; }
	.tl-head { display: flex; align-items: baseline; gap: 12px; }
	.tl-head h2 { margin: 0; }
	.saving { font-size: 12px; color: var(--accent); }
	.lost { font-size: 13px; color: var(--accent); }
	.result { display: grid; gap: 10px; min-width: 0; }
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

	.strip { display: flex; flex-wrap: wrap; align-items: start; gap: 14px 32px; }
	.opt { display: grid; gap: 6px; align-content: start; }
	.label { font-size: 12px; color: var(--ink-soft); }
	.seg { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); }
	.seg button { height: 24px; padding: 0 10px; border: none; border-radius: 4px; background: none; color: var(--ink-soft); cursor: pointer; font-size: 12px; }
	.seg button:hover { color: var(--ink); }
	.seg button.on { background: var(--raised); color: var(--ink); }
	.steppers { display: flex; gap: 16px; }
	.stepper { display: inline-flex; align-items: center; gap: 6px; height: 30px; font-size: 12px; }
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
	.help { font-size: 12px; max-width: 300px; }
	.music { flex: 1; min-width: 280px; max-width: 420px; }
	.song { display: flex; gap: 6px; align-items: center; }
	.song select { flex: 1; min-width: 0; }
	.slider { display: flex; align-items: center; gap: 6px; font-size: 12px; }
	.slider .faint { width: 48px; }
	.slider input { flex: 1; min-width: 0; accent-color: var(--accent); }
	.slider b { min-width: 38px; text-align: right; font-weight: 600; color: var(--accent); }

	.go { display: flex; align-items: center; gap: 10px; padding-top: 14px; border-top: 1px solid var(--line); }
	.name-field { display: flex; align-items: center; gap: 10px; flex: 1; max-width: 560px; }
	.name-field .field { flex: 1; height: 34px; }
	.go .btn { height: 34px; padding: 0 18px; }
	.err { color: var(--danger); font-size: 13px; }
	.due { color: var(--accent); font-size: 12px; }

	.out { display: grid; gap: 8px; }
	.stage { font-size: 13px; }
	.bar { display: block; height: 6px; border-radius: 3px; background: var(--sunk); overflow: hidden; }
	.bar span { display: block; height: 100%; background: var(--accent); transition: width 0.3s; }
	.bar.small { display: inline-block; width: 80px; vertical-align: middle; margin-right: 6px; }
	.player { width: 100%; max-width: 960px; aspect-ratio: 16 / 9; border-radius: var(--radius-sm); background: black; }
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
	.yt { white-space: nowrap; font-size: 12px; }
	.yt a { color: var(--accent); }
	.yt .faint { margin-left: 6px; }
	.reels tr.note td { font-size: 12px; color: var(--ink-soft); border-bottom: 1px solid var(--line); padding-top: 0; }
	.reels tr.note td.err { color: var(--danger); }
	.youtube-off { font-size: 12px; margin-bottom: 8px; }
	.youtube-off a { color: var(--accent); }

	.upload { width: 560px; max-width: calc(100vw - 32px); margin: auto; padding: 20px; border: 1px solid var(--line-strong); border-radius: var(--radius); background: var(--surface); color: var(--ink); }
	.upload .row { display: flex; align-items: center; gap: 12px; }
	.upload .label { width: 64px; font-size: 13px; }
	.upload::backdrop { background: rgb(0 0 0 / 55%); }
	.upload form { display: grid; gap: 12px; }
	.upload h2 { font-size: 16px; margin: 0; }
	.field-label { display: grid; gap: 4px; font-size: 12px; color: var(--ink-soft); }
	.field-label .field { font-size: 14px; color: var(--ink); }
	.upload textarea { resize: vertical; font: inherit; }
	.buttons { display: flex; justify-content: flex-end; gap: 8px; }
	.status.ready { color: var(--ok); }
	.status.failed { color: var(--danger); }
	.status.draft { color: var(--ink-faint); }
</style>
