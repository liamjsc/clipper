<script lang="ts">
	import { enhance } from '$app/forms';
	import { beforeNavigate, invalidateAll, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { chipLabel, playerNames } from '$lib/clips';
	import FramingControls from '$lib/components/FramingControls.svelte';
	import LinePanel from '$lib/components/LinePanel.svelte';
	import ReelPlayer, { type Framing } from '$lib/components/ReelPlayer.svelte';
	import { cropLabel, ZOOM_STEP, zoomRect, zoomStep, type Crop, type CropEnd, type Rect } from '$lib/crop';
	import ReelTimeline from '$lib/components/ReelTimeline.svelte';
	import { REEL_AUDIO, REEL_ORDERS, YOUTUBE_PRIVACY, type ReelAudio, type ReelOrder, type YouTubePrivacy } from '$lib/domain';
	import { DraftLines } from '$lib/draft.svelte';
	import { framingClipboard } from '$lib/framing.svelte';
	import { formatLength, formatWhen } from '$lib/format';
	import { count } from '$lib/library';
	import { clampMusicStart, type Song } from '$lib/music';
	import { ReelPlayback, type PlayLine } from '$lib/reelplayer.svelte';
	import {
		DEFAULT_SPEC,
		fillSummary,
		offlineFiles,
		offlineNote,
		ORIGINAL_UNDER_MUSIC,
		PAD_MAX_S,
		PAD_STEP_S,
		paddedSpan,
		reelLines,
		reelName,
		reelSpecOf,
		TITLE_LENGTHS,
		type Padding,
		type ReelFilter,
		type ReelSpec
	} from '$lib/reels';
	import type { LiveReel, OpenReel } from '$lib/server/reels';
	import { sessionLabel, videoUrl } from '$lib/sessions';
	import { call, TagFlow, type Tone } from '$lib/tagflow.svelte';
	import { frameContaining, frameStart } from '$lib/timecode';
	import { clipLine, lineAt, reelTimeOf, sameLine, timelineDuration, trimLine, type Line } from '$lib/timeline';
	import { youtubeUrl, type VideoMeta } from '$lib/youtube';
	import { songStatus, type SongJob } from '$lib/ytdlp';
	import type { ZoomPreset } from '$lib/zoomDefaults';

	let { data } = $props();

	const first = untrack(() => data);
	/** The chips, order, and padding a fill uses, and the render options. A draft's options save as they change. */
	let spec = $state<ReelSpec>(structuredClone(first.spec));
	let name = $state(first.open?.name ?? '');
	/** The reel the player and timeline show, as last loaded, and its lines as the timeline edits them. */
	let opened = $state.raw<OpenReel | null>(first.open);
	let draft = $state.raw<DraftLines | null>(first.open ? new DraftLines(first.open) : null);
	let fillOpen = $state(!first.open);
	/** What the chips match right now, before Fill timeline. */
	let matching = $state.raw(first.preview);
	let reels = $state.raw<LiveReel[]>(first.reels);
	let autoplay = $state(false);
	let error = $state('');
	let sending = $state(false);
	let songs = $state.raw<Song[]>(first.songs);
	let songNote = $state('');
	let adding = $state(false);
	let listening = $state(false);
	let songPlayer = $state<HTMLAudioElement>();
	let songInput = $state<HTMLInputElement>();
	/** The YouTube link typed under Music, and the download it started, which the page follows on `/api/jobs`. */
	let songLink = $state('');
	let songJobId = $state<number | null>(null);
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
			if (d.open?.id === opened?.id) return;
			spec = structuredClone(d.spec);
			name = d.open?.name ?? '';
			matching = d.preview;
			fillOpen = !d.open;
			show(d.open);
		});
	});

	/** Opens a reel on the player and timeline. Its lines get a new editor when it is another reel, or no longer a draft. */
	function show(reel: OpenReel | null) {
		opened = reel;
		if (reel?.id !== draft?.reelId || (reel !== null && (reel.status === 'draft') !== draft?.editable)) draft = reel ? new DraftLines(reel) : null;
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
			if (n === asked && res.ok) matching = await res.json();
		}, 120);
		return () => clearTimeout(timer);
	});

	const known = $derived({ sessions: data.sessions, players: data.players, actions: data.actions });
	const editable = $derived(draft?.editable ?? true);
	/** The name a reel takes when none is typed, from the chips it was filled with. */
	const defaultName = $derived(reelName(opened?.filter ?? spec.filter, known));
	const busy = $derived(reels.some((r) => r.status === 'queued' || r.status === 'rendering' || r.upload?.status === 'queued' || r.upload?.status === 'uploading'));
	const connected = $derived(data.youtube.kind === 'connected');
	const live = $derived(reels.find((r) => r.id === opened?.id) ?? null);
	const ownPadding = $derived(data.actions.filter((a) => a.padBeforeS !== null || a.padAfterS !== null).map((a) => a.label));
	const listed = $derived([...reels.filter((r) => r.status === 'draft'), ...reels.filter((r) => r.status !== 'draft')]);
	const titleOf = (r: { name: string; filter: ReelFilter }) => r.name || reelName(r.filter, known);

	const clipsById = $derived(new Map(data.clips.map((c) => [c.id, c])));
	/** The files the lines cut from that are not on this disk. The reel can't render until they are back. */
	const offline = $derived(draft ? offlineFiles(draft.lines, clipsById) : []);
	const playback = new ReelPlayback();
	const titleS = $derived(opened ? spec.titleS : 0);
	const playLines = $derived(
		(draft?.settled ?? []).flatMap((l): PlayLine[] => {
			const c = clipsById.get(l.clipId);
			return c ? [{ ...l, sourceId: c.sourceId, fps: c.sourceFps }] : [];
		})
	);
	$effect(() => playback.load(playLines, titleS));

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

	beforeNavigate(() => void draft?.flush());

	function setUrl(id: number | null) {
		const url = new URL(page.url);
		url.search = id === null ? '' : `?reel=${id}`;
		replaceState(url, {});
	}

	const failure = (e: unknown) => (e instanceof TypeError ? "Can't reach clipper's server." : (e as Error).message);

	/** Opens a reel: its fill, lines, and options, with the player at 0. */
	async function openReel(id: number, play = false) {
		await draft?.flush();
		const reel: OpenReel | null = await call('GET', `/api/reels/${id}`).catch(() => null);
		if (!reel) return;
		spec = reelSpecOf(reel);
		name = reel.name;
		fillOpen = false;
		autoplay = play;
		error = '';
		show(reel);
		playback.seek(0);
		setUrl(reel.id);
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	async function startNew() {
		await draft?.flush();
		show(null);
		spec = structuredClone(DEFAULT_SPEC);
		name = '';
		fillOpen = true;
		error = '';
		setUrl(null);
		playback.seek(0);
	}

	const same = (a: readonly Line[], b: readonly Line[]) => a.length === b.length && a.every((l, i) => sameLine(l, b[i]));
	/** True when the timeline is no longer what its fill made, so filling again would lose hand edits. */
	const handEdited = $derived(!!opened && !!draft && !same(draft.lines, reelLines(reelSpecOf(opened), data.clips).lines.map(clipLine)));

	/** Writes the chips' clips as the timeline's lines: a new draft, or the open draft filled again. */
	async function fill() {
		error = '';
		sending = true;
		try {
			if (opened && draft?.editable) {
				if (handEdited && !confirm('Fill the timeline again? The lines you changed by hand go back to what the chips pick.')) return;
				await draft.flush();
				const filled: OpenReel = await call('POST', `/api/reels/${opened.id}/fill`, {
					filter: spec.filter,
					order: spec.order,
					padBeforeS: spec.padBeforeS,
					padAfterS: spec.padAfterS
				});
				opened = filled;
				draft = new DraftLines(filled);
			} else {
				const made: OpenReel = await call('POST', '/api/reels', { name, ...spec });
				show(made);
				setUrl(made.id);
			}
			fillOpen = false;
			playback.seek(0);
			await poll();
		} catch (e) {
			error = failure(e);
		} finally {
			sending = false;
		}
	}

	function pick<K extends 'sessionIds' | 'playerIds' | 'actionKeys'>(key: K, value: ReelFilter[K][number]) {
		const list = spec.filter[key] as (typeof value)[];
		spec.filter[key] = (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]) as ReelFilter[K];
	}

	const step = (s: number, by: number) => Math.min(PAD_MAX_S, Math.max(0, Math.round((s + by) / PAD_STEP_S) * PAD_STEP_S));
	const padHelp = $derived(
		`Room before and after each clip, for the cut and the music.${ownPadding.length ? ` Actions with their own padding (${ownPadding.join(', ')}) keep it.` : ''}`
	);

	/** The lines the last padding change made. Its note shows while the timeline still holds them. */
	let repadded = $state.raw<Line[] | null>(null);
	let padding = Promise.resolve();

	/**
	 * Steps one side of the open draft's padding and pads every line again on the server, as one undo
	 * step. Hand trims are replaced. Steps run one at a time, each from the lines the last one left.
	 */
	function pad(key: 'padBeforeS' | 'padAfterS', by: number) {
		const reel = opened;
		const lines = draft;
		if (!reel || !lines?.editable) return;
		const was: Padding = { padBeforeS: spec.padBeforeS, padAfterS: spec.padAfterS };
		const next: Padding = { ...was, [key]: step(was[key], by) };
		if (next[key] === was[key]) return;
		const show = (p: Padding) => {
			spec.padBeforeS = p.padBeforeS;
			spec.padAfterS = p.padAfterS;
		};
		const put = async (p: Padding) => {
			const saved: OpenReel = await call('PUT', `/api/reels/${reel.id}/padding`, p);
			if (opened?.id === saved.id) opened = saved;
			return saved;
		};
		const undoable = (p: Padding) => async () => {
			await put(p);
			show(p);
		};
		show(next);
		padding = padding.then(async () => {
			try {
				await lines.flush();
				const before = lines.lines;
				const saved = await put(next);
				lines.commit('change the padding', before, saved.lines, { undo: undoable(was), redo: undoable(next) });
				repadded = lines.lines;
			} catch (e) {
				show(was);
				error = failure(e);
			}
		});
	}

	const titleAt = (by: number) => TITLE_LENGTHS[TITLE_LENGTHS.indexOf(spec.titleS as (typeof TITLE_LENGTHS)[number]) + by];

	/** The render options and name, which a draft saves 300 ms after they change. */
	const options = $derived({
		name: name.trim(),
		titleS: spec.titleS,
		audio: spec.audio,
		musicPath: spec.musicPath,
		musicGain: spec.musicGain,
		originalGain: spec.originalGain,
		musicStartS: spec.musicStartS
	});
	let savingOptions = $state(false);
	$effect(() => {
		const o = options;
		const reel = untrack(() => opened);
		if (!reel || reel.status !== 'draft') return;
		if (Object.entries(o).every(([k, v]) => reel[k as keyof typeof o] === v)) return;
		savingOptions = true;
		const timer = setTimeout(async () => {
			const saved: OpenReel | null = await call('PATCH', `/api/reels/${reel.id}`, o).catch((e) => ((error = failure(e)), null));
			if (saved && opened?.id === saved.id) opened = saved;
			savingOptions = false;
		}, 300);
		return () => clearTimeout(timer);
	});

	/** Picks a song, or none. A first song puts the clips' sound under it, and none turns both back up and the song's start back to 0. */
	function pickSong(song: string | null) {
		songPlayer?.pause();
		if (song && !spec.musicPath) spec.originalGain = ORIGINAL_UNDER_MUSIC;
		if (!song) {
			spec.musicGain = 1;
			spec.originalGain = 1;
			spec.musicStartS = 0;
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
		const added: { name: string; songs: Song[] } = await res.json();
		songs = added.songs;
		pickSong(added.name);
		songNote = `Added ${added.name} to the music folder.`;
	}

	async function downloadFromYoutube() {
		const url = songLink.trim();
		if (!url || songJobId !== null) return;
		try {
			songNote = 'Starting the download…';
			songJobId = (await call('POST', '/api/music/youtube', { url })).jobId;
		} catch (e) {
			songNote = failure(e);
		}
	}

	async function stopDownload() {
		const id = songJobId;
		if (id === null) return;
		songJobId = null;
		songNote = 'Stopped the download.';
		await call('DELETE', `/api/music/youtube/${id}`).catch(() => null);
	}

	$effect(() => {
		const id = songJobId;
		if (id === null) return;
		const follow = async () => {
			const jobs: { songs: [number, SongJob][] } | null = await call('GET', '/api/jobs').catch(() => null);
			if (!jobs || songJobId !== id) return;
			const job = jobs.songs.find(([k]) => k === id)?.[1];
			if (!job) {
				songJobId = null;
				songNote = 'The download stopped.';
				return;
			}
			songNote = songStatus(job);
			if (job.status === 'failed') songJobId = null;
			if (job.status !== 'done') return;
			songJobId = null;
			songLink = '';
			songs = await call('GET', '/api/music');
			if (editable) pickSong(job.file);
		};
		void follow();
		const timer = setInterval(follow, 500);
		return () => clearInterval(timer);
	});

	function listen() {
		if (!songPlayer) return;
		if (songPlayer.paused) {
			playback.pause();
			songPlayer.volume = spec.musicGain;
			void songPlayer.play();
		} else songPlayer.pause();
	}

	/** Playing the highlight stops the song playing on its own. */
	$effect(() => {
		if (playback.playing) untrack(() => songPlayer?.pause());
	});

	/** The picked song's length: ffprobe's, or the browser's when ffprobe couldn't read it. */
	let heardS = $state(0);
	const songS = $derived(songs.find((s) => s.name === spec.musicPath)?.durationS ?? (heardS > 0 ? heardS : null));
	const stageSong = $derived(
		spec.musicPath ? { src: `/media/music/${encodeURIComponent(spec.musicPath)}`, startS: spec.musicStartS, songS: songS ?? Infinity, gain: spec.musicGain } : null
	);

	/** True while the song's bar on the timeline is selected, so the arrows nudge it. A line selected unselects it. */
	let songPicked = $state(false);
	const songOn = $derived(songPicked && !!spec.musicPath && editable);
	$effect(() => {
		if (draft && draft.count > 0) untrack(() => (songPicked = false));
	});

	/** Moves the song's start as one undo step. The options save it with the rest. */
	function slideSong(fromS: number, toS: number, label = 'slide the song') {
		if (!draft?.editable || fromS === toS) return;
		const set = (s: number) => async () => void (spec.musicStartS = s);
		spec.musicStartS = toS;
		draft.recordRequests(label, { undo: set(fromS), redo: set(toS) }, async () => {});
	}

	function nudgeSong(by: number) {
		if (!draft) return;
		const toS = clampMusicStart(Math.round((spec.musicStartS + by) * 1000) / 1000, songS ?? Infinity, timelineDuration(draft.lines, titleS));
		slideSong(spec.musicStartS, toS, 'nudge the song');
	}

	const percent = (g: number) => `${Math.round(g * 100)}%`;

	/** Queues the open draft's render, after its lines and options are saved. It is read-only from here on. */
	async function render() {
		if (!opened || !draft) return;
		error = '';
		sending = true;
		try {
			await draft.flush();
			await call('PATCH', `/api/reels/${opened.id}`, options);
			await call('POST', `/api/reels/${opened.id}/render`);
			const queued: OpenReel = await call('GET', `/api/reels/${opened.id}`);
			name = queued.name;
			autoplay = true;
			show(queued);
		} catch (e) {
			error = failure(e);
		} finally {
			sending = false;
		}
		await poll();
	}

	async function editCopy(id: number) {
		error = '';
		const copy: OpenReel | null = await call('POST', `/api/reels/${id}/copy`).catch((e) => ((error = failure(e)), null));
		if (!copy) return;
		await poll();
		await openReel(copy.id);
	}

	async function remove(r: LiveReel) {
		const draftOnly = r.status === 'draft';
		if (!confirm(draftOnly ? `Discard the draft “${titleOf(r)}”?` : `Delete “${r.name}” and its video file?`)) return;
		await fetch(`/api/reels/${r.id}`, { method: 'DELETE' });
		if (opened?.id === r.id) await startNew();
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

	const renderedOn = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
	const fileOf = (path: string | null) => path?.split('/').at(-1) ?? '';

	let strip = $state<HTMLElement>();
	const selectedLine = $derived(draft?.lines.find((l) => l.clipId === draft?.selected) ?? null);
	const selectedClip = $derived(selectedLine ? clipsById.get(selectedLine.clipId) : undefined);
	const names = $derived(playerNames(data.clips.flatMap((c) => c.tagRows)));

	/** What the line panel's status line says: the tag step's prompt, or the last message. */
	let lineNote = $state.raw<{ text: string; tone: Tone } | null>(null);
	/** The end of the selected line's crop the stage is framing over the full frame, or null to show the result. */
	let editing = $state<CropEnd | null>(null);
	$effect(() => {
		void draft?.selected;
		lineNote = null;
		editing = null;
	});
	/** Playing shows the result. */
	$effect(() => {
		if (playback.playing) untrack(() => (editing = null));
	});

	const playheadInSelected = $derived.by(() => {
		if (!draft || !selectedLine) return false;
		const place = lineAt(draft.lines, playback.t, titleS);
		return place?.kind === 'line' && place.index === draft.index;
	});

	/** Picks the end to frame, pausing, and seeks to it: a move's end always, a hold only when the playhead is outside the line. */
	function editEnd(end: CropEnd | null) {
		editing = end;
		if (!end || !draft || !selectedLine || !selectedClip) return;
		playback.pause();
		if (!selectedLine.crop?.end && playheadInSelected) return;
		const at = end === 'start' ? selectedLine.inS : selectedLine.outS - 1 / selectedClip.sourceFps;
		playback.seek(reelTimeOf(draft.lines, draft.index, at, titleS));
	}

	/** The lines before a drag or a burst of scrolls on the overlay began, so the whole gesture is one undo step. */
	let cropBefore: Line[] | null = null;
	function frameEnd(end: CropEnd, rect: Rect, live: boolean) {
		const crop = selectedLine?.crop;
		if (!draft || !selectedLine || !crop) return;
		const id = selectedLine.clipId;
		const next = draft.lines.map((l) => (l.clipId === id ? { ...l, crop: { ...crop, [end]: rect } } : l));
		if (live) {
			cropBefore ??= draft.lines;
			draft.preview(next);
			return;
		}
		const before = cropBefore ?? draft.lines;
		cropBefore = null;
		if (!same(before, next)) draft.commit('frame the line', before, next);
	}

	/** The rect the stage frames, while a crop is being adjusted, paused, with the playhead in its line. */
	const framing = $derived.by((): Framing | null => {
		const crop = selectedLine?.crop;
		const end = editing;
		if (!end || !crop || !selectedClip || !draft?.editable || draft.count !== 1 || playback.playing || !playheadInSelected) return null;
		return { rect: end === 'end' && crop.end ? crop.end : crop.start, source: selectedClip.sourceSize, onchange: (rect, live) => frameEnd(end, rect, live) };
	});

	const zoomBy = (steps: number) => framing?.onchange(zoomRect(framing.rect, zoomStep(framing.rect) + steps * ZOOM_STEP), false);

	/** Saves or clears a preset's rect for the selected line's video. It belongs to the video, not the line, so it is not a step in the history. */
	async function saveZoomDefault(zoom: ZoomPreset, rect: Rect | null) {
		const clip = selectedClip;
		if (!clip) return;
		try {
			await call('PUT', `/api/videos/${clip.sourceId}/zoom-defaults`, { zoom, rect });
			await invalidateAll();
			lineNote = { text: rect ? `Saved as ${clip.fileName}’s ${zoom}×. ${zoom}× puts any line from it there.` : `Cleared ${clip.fileName}’s ${zoom}×.`, tone: 'info' };
		} catch (e) {
			lineNote = { text: `Not saved: ${failure(e)}`, tone: 'error' };
		}
	}

	const cropOf = (clipId: number) => draft?.lines.find((l) => l.clipId === clipId)?.crop ?? null;

	const tagFlow = new TagFlow({
		actions: () => data.actions,
		players: () => data.players,
		recent: () => data.recent,
		target: () => (draft?.editable && draft.count === 1 ? draft.selected : null),
		tags: () => data.clips.flatMap((c) => c.tagRows),
		refresh: invalidateAll,
		commit: (label, server) => draft?.recordRequests(label, server, invalidateAll),
		undo: () => void stepHistory('undo'),
		clipLabel: (clipId) => clipsById.get(clipId)?.name ?? 'the clip',
		say: (text, tone = 'info') => (lineNote = { text, tone }),
		wrote: () => {},
		failed: (e) => (lineNote = { text: `Not saved: ${failure(e)}`, tone: 'error' }),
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
		if (draft.count > 1) {
			lineNote = { text: 'Select one line to trim it.', tone: 'hint' };
			return;
		}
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

	const removeSelected = () => draft?.removeSelected();

	/** Copies the panel's line's framing, or the full frame, for Paste framing here or in the editor. */
	function copyFraming() {
		if (!selectedLine) return;
		framingClipboard.copied = { crop: selectedLine.crop };
		lineNote = { text: `Copied the framing: ${cropLabel(selectedLine.crop)}.`, tone: 'info' };
	}

	/** Puts `crop` on every selected line: one save and one undo step. A move keeps its rects, which run from each line's in to its out. */
	function frameSelected(crop: Crop | null) {
		if (!draft?.count) return;
		const ids = draft.selection.ids;
		draft.set(draft.count === 1 ? 'paste the framing' : `paste the framing on ${draft.count} lines`, draft.lines.map((l) => (ids.has(l.clipId) ? { ...l, crop } : l)));
	}

	/** Puts the panel's line's framing on every line. */
	function frameAll() {
		if (!draft || !selectedLine) return;
		const crop = selectedLine.crop;
		draft.set('apply the framing to every line', draft.lines.map((l) => ({ ...l, crop })));
	}
	/** Keys with the timeline focused. A rendered reel takes only the ones in READ_ONLY_KEYS. */
	const timelineKeys: Record<string, (e: KeyboardEvent) => void> = {
		' ': (e) => e.repeat || playback.toggle(),
		ArrowLeft: (e) => (songOn ? nudgeSong(e.shiftKey ? -1 : -0.1) : e.shiftKey ? playback.seek(playback.t - 1) : playback.step(-1)),
		ArrowRight: (e) => (songOn ? nudgeSong(e.shiftKey ? 1 : 0.1) : e.shiftKey ? playback.seek(playback.t + 1) : playback.step(1)),
		Escape: () => (editing ? (editing = null) : songOn ? (songPicked = false) : draft?.deselect()),
		'[': () => endAtPlayhead('in'),
		']': () => endAtPlayhead('out'),
		Delete: removeSelected,
		Backspace: removeSelected
	};
	const READ_ONLY_KEYS = new Set([' ', 'ArrowLeft', 'ArrowRight', 'Escape']);

	/** Cmd (or Ctrl) keys with the timeline focused. A key whose `when` is false stays with the browser. */
	const commandKeys: Record<string, { when: () => boolean; run: (e: KeyboardEvent) => void }> = {
		z: { when: () => !!draft?.editable, run: (e) => void stepHistory(e.shiftKey ? 'redo' : 'undo') },
		a: { when: () => !!draft?.editable, run: () => draft?.selectAll() },
		c: { when: () => selectedLine !== null, run: copyFraming },
		v: { when: () => !!draft?.editable && draft.count > 0 && framingClipboard.copied !== null, run: () => frameSelected(framingClipboard.copied?.crop ?? null) }
	};

	/**
	 * Keys while the timeline or its panel has focus. With a line selected and no name field open,
	 * an action key starts tagging its clip. The name field keeps its own keys.
	 */
	function timelineKey(e: KeyboardEvent) {
		if (!draft || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
		if ((e.metaKey || e.ctrlKey) && !e.altKey) {
			const command = commandKeys[e.key.toLowerCase()];
			if (command?.when()) {
				e.preventDefault();
				command.run(e);
			}
			return;
		}
		if (e.altKey) return;
		const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
		const action = draft.editable && draft.count === 1 ? data.actions.find((a) => a.key === key) : undefined;
		if (action) {
			e.preventDefault();
			if (!e.repeat) tagFlow.feed({ kind: 'action', actionId: action.id });
			return;
		}
		const run = timelineKeys[key];
		if (!run || (!draft.editable && !READ_ONLY_KEYS.has(key))) return;
		e.preventDefault();
		run(e);
	}

	function onkeydown(e: KeyboardEvent) {
		const el = e.target as HTMLElement;
		if (e.defaultPrevented || el.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
		if (framing && ['+', '=', '-', '_'].includes(e.key)) {
			e.preventDefault();
			zoomBy(e.key === '+' || e.key === '=' ? 1 : -1);
			return;
		}
		if (editing && e.key === 'Escape') {
			e.preventDefault();
			editing = null;
			return;
		}
		if (e.key === ' ' && opened) {
			e.preventDefault();
			playback.toggle();
		}
	}
</script>

<svelte:head><title>Highlights · clipper</title></svelte:head>
<svelte:window {onkeydown} />

<main class="page">
	<h1>Highlights</h1>

	<section class="panel fill" aria-label="Fill" data-fill={fillOpen && editable ? 'open' : 'closed'}>
		{#if fillOpen && editable}
			<div class="fill-head">
				<h2 class="eyebrow">Fill</h2>
				{#if opened}<button class="link small" onclick={() => (fillOpen = false)}>Close</button>{/if}
			</div>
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
			<div class="strip-opts">
				<div class="opt">
					<span class="label">Order</span>
					<div class="seg" role="group" aria-label="Order">
						{#each REEL_ORDERS as o (o)}<button class:on={spec.order === o} onclick={() => (spec.order = o)}>{ORDER_LABELS[o]}</button>{/each}
					</div>
				</div>
				<span class="spacer"></span>
				<div class="go-fill">
					<p class="total" data-total>
						<b class="mono">{matching.lines.length}</b>
						{matching.lines.length === 1 ? 'clip' : 'clips'} · <b class="mono">{formatLength(timelineDuration(matching.lines, 0))}</b>
					</p>
					<button class="btn primary" disabled={sending || matching.lines.length === 0} onclick={fill} data-fill-button>Fill timeline</button>
				</div>
			</div>
			{#if matching.removed.length}
				<p class="removed">
					<span class="faint">Left out</span>
					{#each matching.removed as c (c.id)}
						<button class="chip" title="Put it back" onclick={() => (spec.filter.excludeClipIds = spec.filter.excludeClipIds.filter((id) => id !== c.id))}>{c.name} ↺</button>
					{/each}
				</p>
			{/if}
			{#if !data.total}<p class="faint">No clips yet. Open a video and mark some.</p>{/if}
		{:else if opened}
			<button class="summary" disabled={!editable} onclick={() => (fillOpen = true)} data-summary>
				<span class="eyebrow">Fill</span>
				<span>{fillSummary(opened.filter, known, draft?.lines.length ?? 0)}</span>
				{#if editable}<span class="faint change">Change</span>{/if}
			</button>
		{/if}
	</section>

	{#if opened}
		<section class="preview" aria-label="Preview">
			<ReelPlayer
				player={playback}
				name={name.trim() || defaultName}
				muted={spec.audio === 'none'}
				volume={spec.musicPath ? spec.originalGain : 1}
				song={stageSong}
				{cropOf}
				{framing}
			/>
			<aside class="side">
				{#if draft && selectedLine && selectedClip}
					<FramingControls
						crop={selectedLine.crop}
						heading="{draft.index + 1} · {selectedClip.name}"
						source={selectedClip.sourceSize}
						defaults={selectedClip.zoomDefaults}
						onsave={(zoom, rect) => void saveZoomDefault(zoom, rect)}
						editable={draft.editable}
						{editing}
						onedit={editEnd}
						onset={(label, crop) => draft && draft.set(label, draft.lines.map((l) => (l.clipId === selectedLine.clipId ? { ...l, crop } : l)))}
						count={draft.count}
						onpaste={frameSelected}
						onapplyall={frameAll}
					/>
				{:else}
					<h2 class="eyebrow">Framing</h2>
					<p class="faint side-hint">Select a line on the timeline to zoom in on part of its frame.</p>
				{/if}
			</aside>
		</section>
	{/if}

	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<section class="timeline" aria-label="Timeline" onkeydown={timelineKey} data-timeline>
		<div class="tl-head">
			<h2>Timeline</h2>
			{#if draft}
				<span class="mono faint" data-length>{count(draft.lines.length, 'line')} · {formatLength(timelineDuration(draft.lines, titleS))}</span>
				<div class="pad" role="group" aria-label="Padding" title={padHelp} data-padding>
					<span class="label">Padding</span>
					{#each PADS as [key, label] (key)}
						<span class="stepper" data-pad={key}>
							<span class="faint">{label}</span>
							<button aria-label="{label} less" disabled={!draft.editable || spec[key] <= 0} onclick={() => pad(key, -PAD_STEP_S)}>−</button>
							<b class="mono">{spec[key].toFixed(1)} s</b>
							<button aria-label="{label} more" disabled={!draft.editable || spec[key] >= PAD_MAX_S} onclick={() => pad(key, PAD_STEP_S)}>+</button>
						</span>
					{/each}
				</div>
				{#if draft.saving || savingOptions}<span class="saving" data-saving title="Saving the draft">● Saving</span>{/if}
				{#if repadded && draft.lines === repadded}<span class="faint pad-note" data-pad-note>Padding applied to all lines; hand trims were replaced. Cmd+Z undoes.</span>{/if}
				{#if !draft.editable}<span class="faint">Rendered, so it no longer changes</span>{/if}
			{/if}
		</div>
		{#if draft && opened}
			{#if draft.lost}
				<p class="lost" data-lost>{draft.lost === 1 ? 'A line left' : `${draft.lost} lines left`} this timeline because {draft.lost === 1 ? 'its clip was' : 'their clips were'} deleted.</p>
			{/if}
			{#if draft.error}<p class="err">{draft.error}</p>{/if}
			<ReelTimeline
				{draft}
				clips={clipsById}
				{titleS}
				{playback}
				song={spec.musicPath ? { name: spec.musicPath, startS: spec.musicStartS, songS } : null}
				songSelected={songOn}
				onpicksong={() => (songPicked = true)}
				onslide={(fromS, toS) => slideSong(fromS, toS)}
				bind:strip
			/>
			{#if selectedLine && selectedClip}
				<LinePanel
					{draft}
					line={selectedLine}
					clip={{ name: selectedClip.name, sourceFps: selectedClip.sourceFps, sourceDurationS: selectedClip.sourceDurationS, tags: selectedClip.tagRows }}
					fromClip={clipLine({ clip: selectedClip, ...paddedSpan(selectedClip, opened) })}
					href={videoUrl(selectedClip.fileName, selectedClip.id)}
					flow={tagFlow}
					actions={data.actions}
					chip={(tag) => chipLabel(tag, names)}
					status={tagFlow.prompt ?? lineNote}
				/>
			{/if}
		{:else}
			<div class="empty-strip" data-empty-timeline><span class="faint">Pick clips, then Fill timeline</span></div>
		{/if}
	</section>

	<section class="panel options" aria-label="Options">
		<h2 class="eyebrow">Options</h2>
		<fieldset class="strip-opts" disabled={!editable}>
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
			<div class="opt">
				<span class="label">Audio</span>
				<div class="seg" role="group" aria-label="Audio">
					{#each REEL_AUDIO as a (a)}<button class:on={spec.audio === a} onclick={() => (spec.audio = a)}>{AUDIO_LABELS[a]}</button>{/each}
				</div>
			</div>
			<div
				class="opt music"
				role="group"
				aria-label="Music"
				ondragover={(e) => e.preventDefault()}
				ondrop={(e) => {
					e.preventDefault();
					if (editable) void addSong(e.dataTransfer?.files[0]);
				}}
			>
				<span class="label">Music</span>
				<div class="song">
					<select class="field" value={spec.musicPath ?? ''} onchange={(e) => pickSong(e.currentTarget.value || null)} aria-label="Song">
						<option value="">None</option>
						{#each songs as song (song.name)}<option value={song.name}>{song.name}</option>{/each}
					</select>
					<button class="btn small" disabled={!spec.musicPath} onclick={listen} aria-label="Preview the song">{listening ? '■' : '▶'}</button>
					<button class="btn small" disabled={adding} onclick={() => songInput?.click()}>Add a song</button>
					<input type="file" hidden accept=".mp3,.m4a,.wav,.aac" bind:this={songInput} onchange={(e) => addSong(e.currentTarget.files?.[0])} />
				</div>
				<form
					class="song"
					onsubmit={(e) => {
						e.preventDefault();
						void downloadFromYoutube();
					}}
				>
					<input
						class="field"
						bind:value={songLink}
						placeholder="YouTube URL"
						aria-label="YouTube URL"
						inputmode="url"
						autocomplete="off"
						spellcheck="false"
						disabled={songJobId !== null}
						data-youtube-url
					/>
					{#if songJobId === null}
						<button class="btn small" disabled={!songLink.trim()} data-download>Download</button>
					{:else}
						<button type="button" class="btn small" onclick={stopDownload} data-stop-download>Stop</button>
					{/if}
				</form>
				<p class="help faint" data-song-note>{songNote || 'Drop a song here. It loops if short and fades out at the end.'}</p>
				{#if spec.musicPath}
					<audio
						bind:this={songPlayer}
						bind:duration={heardS}
						src="/media/music/{encodeURIComponent(spec.musicPath)}"
						onplay={() => (listening = true)}
						onpause={() => (listening = false)}
					></audio>
					<label class="slider">
						<span class="faint">Music</span>
						<input type="range" min="0" max="1" step="0.05" bind:value={spec.musicGain} oninput={() => songPlayer && (songPlayer.volume = spec.musicGain)} />
						<b class="mono">{percent(spec.musicGain)}</b>
					</label>
					<label class="slider" title={spec.audio === 'none' ? 'Audio is None, so the clips have no sound' : ''}>
						<span class="faint">Original</span>
						<input type="range" min="0" max="1" step="0.05" bind:value={spec.originalGain} disabled={spec.audio === 'none'} />
						<b class="mono">{spec.audio === 'none' ? 'off' : percent(spec.originalGain)}</b>
					</label>
				{/if}
			</div>
		</fieldset>

		<div class="go">
			<label class="name-field">
				<span class="label">Name</span>
				<input class="field" bind:value={name} placeholder={defaultName} aria-label="Name" title="The highlight’s opening title, file name, and YouTube title" disabled={!editable} />
			</label>
			{#if !opened || draft?.editable}
				<button
					class="btn primary"
					disabled={sending || !opened || !draft?.lines.length || offline.length > 0}
					title={offline.length ? offlineNote(offline) : undefined}
					onclick={render}
					data-render>Render</button
				>
			{:else}
				<button class="btn primary" onclick={() => opened && editCopy(opened.id)} data-edit-copy>Edit a copy</button>
			{/if}
			{#if opened}<button class="btn" onclick={startNew} data-new>New highlight</button>{/if}
		</div>
		{#if offline.length && draft?.editable}
			<form class="offline" method="POST" action="/?/rescan" use:enhance data-offline-note>
				<span>{offlineNote(offline)}</span>
				<button class="btn small">Rescan</button>
			</form>
		{/if}
		{#if error}<p class="err">{error}</p>{/if}

		{#if live && live.status !== 'draft'}
			<div class="out" data-reel={live.id} data-status={live.status}>
				{#if live.status === 'queued' || live.status === 'rendering'}
					<p class="stage">{stage(live)} <span class="mono faint">{Math.floor(live.progress * 100)}%</span></p>
					<span class="bar"><span style:width="{live.progress * 100}%"></span></span>
				{:else if live.status === 'failed'}
					<p class="err" title={live.error}>The render failed: {live.error?.split('\n').at(-1)}</p>
				{:else if live.status === 'ready'}
					<!-- svelte-ignore a11y_media_has_caption -->
					<video class="rendered" src="/media/reel/{live.id}?v={live.renderedAt}" controls autoplay={autoplay}></video>
					<p class="meta">
						<b>{live.name}</b>
						<span class="faint mono">{formatLength(live.durationS ?? 0)} · {count(live.clips, 'clip')} · {fileOf(live.path)}</span>
						<span class="spacer"></span>
						<button class="btn small" onclick={() => reveal(live)}>Reveal in Finder</button>
					</p>
				{/if}
			</div>
		{/if}
	</section>

	<section class="reels">
		<h2>Highlights <span class="faint">{reels.length}</span></h2>
		{#if reels.length && !connected}
			<p class="faint youtube-off">To upload highlights to YouTube, connect it in <a href="/settings#youtube">Settings</a>.</p>
		{/if}
		{#if reels.length}
			<table>
				<thead><tr><th>Name</th><th class="num">Clips</th><th class="num">Length</th><th>Rendered</th><th>Status</th><th>YouTube</th><th></th></tr></thead>
				<tbody>
					{#each listed as r (r.id)}
						<tr class:on={r.id === opened?.id} data-reel-row={r.id} data-row-status={r.status}>
							<td><button class="link" onclick={() => openReel(r.id)}>{titleOf(r)}</button></td>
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
									{#if r.status === 'draft'}
										<button class="btn small" onclick={() => openReel(r.id)}>Open</button>
										<button class="btn small danger" onclick={() => remove(r)} data-discard>Discard</button>
									{:else}
										<button class="btn small" disabled={r.status !== 'ready'} onclick={() => openReel(r.id, true)}>Play</button>
										<button class="btn small" onclick={() => editCopy(r.id)} data-copy>Edit a copy</button>
										<button class="btn small" disabled={!r.path} onclick={() => reveal(r)}>Reveal</button>
										<button
											class="btn small"
											disabled={r.status !== 'ready' || !r.path || !connected || sendingUp(r)}
											title={connected ? '' : 'Connect YouTube in Settings first'}
											onclick={() => openUpload(r)}>Upload to YouTube</button
										>
										<button class="btn small danger" onclick={() => remove(r)}>Delete</button>
									{/if}
								</div>
							</td>
						</tr>
						{#if r.upload?.status === 'failed'}
							<tr class="note"><td colspan="7" class="err">Upload failed: {r.upload.error} The highlight’s file is still in the reels folder.</td></tr>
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
			<p class="faint">No highlights yet. Rendered highlights are saved in the library’s reels folder.</p>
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

	.fill[data-fill='closed'] { padding: 0; }
	.fill-head { display: flex; align-items: center; justify-content: space-between; }
	.summary { display: flex; align-items: baseline; gap: 12px; width: 100%; padding: 12px 16px; border: none; border-radius: var(--radius); background: none; text-align: left; font-size: 14px; cursor: pointer; }
	.summary:hover:not(:disabled) { background: var(--raised); }
	.summary:disabled { cursor: default; color: var(--ink); }
	.summary .change { margin-left: auto; font-size: 12px; }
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
	.go-fill { display: flex; align-items: center; gap: 14px; align-self: end; }
	.go-fill .btn { height: 34px; padding: 0 18px; }
	.total { font-size: 15px; color: var(--ink-soft); }
	.total b { font-size: 20px; color: var(--ink); }
	.total b:first-child { color: var(--clip); }
	.removed { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; }
	.removed .chip { cursor: pointer; color: var(--ink-soft); }
	.removed .chip:hover { color: var(--ink); }

	.preview { display: grid; grid-template-columns: minmax(0, 960px) minmax(240px, 1fr); gap: 24px; align-items: start; }
	.side { display: grid; gap: 8px; align-content: start; }
	.side-hint { font-size: 12px; line-height: 1.45; }
	.timeline { display: grid; gap: 8px; min-width: 0; }
	.tl-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
	.pad { display: inline-flex; align-items: center; gap: 12px; margin-left: 8px; }
	.pad-note { font-size: 12px; }
	.tl-head h2 { margin: 0; }
	.saving { font-size: 12px; color: var(--accent); }
	.lost { font-size: 13px; color: var(--accent); }
	.empty-strip { display: grid; place-items: center; height: 86px; border: 1px dashed var(--line-strong); border-radius: var(--radius-sm); font-size: 13px; }

	fieldset { margin: 0; padding: 0; border: none; min-width: 0; }
	.strip-opts { display: flex; flex-wrap: wrap; align-items: start; gap: 14px 32px; }
	.spacer { flex: 1; }
	.opt { display: grid; gap: 6px; align-content: start; }
	.label { font-size: 12px; color: var(--ink-soft); }
	.seg { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); }
	.seg button { height: 24px; padding: 0 10px; border: none; border-radius: 4px; background: none; color: var(--ink-soft); cursor: pointer; font-size: 12px; }
	.seg button:hover { color: var(--ink); }
	.seg button.on { background: var(--raised); color: var(--ink); }
	fieldset:disabled .seg button:not(.on) { opacity: 0.4; cursor: default; }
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
	.song select, .song input { flex: 1; min-width: 0; }
	.slider { display: flex; align-items: center; gap: 6px; font-size: 12px; }
	.slider .faint { width: 48px; }
	.slider input { flex: 1; min-width: 0; accent-color: var(--accent); }
	.slider b { min-width: 38px; text-align: right; font-weight: 600; color: var(--accent); }

	.go { display: flex; align-items: center; gap: 10px; padding-top: 14px; border-top: 1px solid var(--line); }
	.name-field { display: flex; align-items: center; gap: 10px; flex: 1; max-width: 560px; }
	.name-field .field { flex: 1; height: 34px; }
	.go .btn { height: 34px; padding: 0 18px; }
	.err { color: var(--danger); font-size: 13px; }
	.offline { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--ink-soft); }

	.out { display: grid; gap: 8px; }
	.stage { font-size: 13px; }
	.bar { display: block; height: 6px; border-radius: 3px; background: var(--sunk); overflow: hidden; }
	.bar span { display: block; height: 100%; background: var(--accent); transition: width 0.3s; }
	.bar.small { display: inline-block; width: 80px; vertical-align: middle; margin-right: 6px; }
	.rendered { width: 100%; max-width: 960px; aspect-ratio: 16 / 9; border-radius: var(--radius-sm); background: black; }
	.meta { display: flex; align-items: baseline; gap: 12px; font-size: 13px; }
	.meta .mono { font-size: 12px; }

	.reels table { width: 100%; border-collapse: collapse; font-size: 13px; }
	.reels th { text-align: left; font-weight: 500; font-size: 11px; color: var(--ink-faint); text-transform: uppercase; letter-spacing: 0.06em; padding: 6px 10px; border-bottom: 1px solid var(--line); }
	.reels td { padding: 6px 10px; border-bottom: 1px solid var(--line); }
	.reels tr.on td { background: color-mix(in srgb, var(--accent) 8%, var(--surface)); }
	.reels tr.on td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
	.num, .reels th.num { text-align: right; }
	.link { padding: 0; border: none; background: none; font-weight: 600; cursor: pointer; text-align: left; }
	.link:hover { text-decoration: underline; }
	.link.small { font-size: 12px; font-weight: 400; color: var(--ink-soft); }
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
