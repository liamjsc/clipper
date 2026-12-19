import { error } from '@sveltejs/kit';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Size } from '../crop.ts';
import { copyName, offlineFiles, reelDates, reelDuration, reelLines, reelName, reelSpecOf, type Known, type Padding, type ReelCandidate, type ReelSpec } from '../reels.ts';
import { sessionName } from '../sessions.ts';
import type { FlowTag } from '../tagflow.svelte.ts';
import { clipLine, repadLines, type Line, type LineSource } from '../timeline.ts';
import type { ZoomDefaults } from '../zoomDefaults.ts';
import { actions, clips, db, gyms, players, reelClips, reels, sessions, sources, type Db } from './db/index.ts';
import { running, uploadStates } from './jobs.ts';
import { sessionOverview } from './queries.ts';

/** The sessions (newest first, with their names and gyms), players, and actions a reel's name and filter chips draw on. */
export function known() {
	return {
		sessions: db()
			.select({ id: sessions.id, date: sessions.date, name: sessions.name, gym: gyms.name })
			.from(sessions)
			.leftJoin(gyms, eq(gyms.id, sessions.gymId))
			.orderBy(desc(sessions.date), desc(sessions.id))
			.all()
			.map((s) => ({ ...s, name: sessionName(s) })),
		players: db().select({ id: players.id, name: players.name }).from(players).orderBy(asc(players.name)).all(),
		actions: db()
			.select({ id: actions.id, key: actions.key, label: actions.label, padBeforeS: actions.padBeforeS, padAfterS: actions.padAfterS })
			.from(actions)
			.orderBy(asc(actions.sort), asc(actions.id))
			.all()
	} satisfies Known;
}

/** Every clip in the library as a reel candidate, with what the Highlights page shows beside it, its tags as rows included. */
export async function reelCandidates() {
	const actionOf = new Map(
		db()
			.select({ id: actions.id, key: actions.key, padBeforeS: actions.padBeforeS, padAfterS: actions.padAfterS })
			.from(actions)
			.all()
			.map((a) => [a.id, a])
	);
	return (await sessionOverview()).flatMap((s) =>
		s.videos
			.flatMap((v) => v.clips.map((c) => ({ v, c })))
			.map(
				({ v, c }, order): ReelCandidate & { fileName: string; offline: boolean; sourceSize: Size; zoomDefaults: ZoomDefaults | null; sprite: typeof v.sprite; tagRows: FlowTag[] } => ({
					id: c.id,
					sessionId: s.id,
					sessionDate: s.date,
					order,
					name: c.name,
					sourceId: v.id,
					sourceDurationS: v.durationS,
					sourceFps: v.fps,
					sourceSize: { width: v.width, height: v.height },
					zoomDefaults: v.zoomDefaults,
					fileName: v.fileName,
					offline: v.state === 'offline',
					sprite: v.sprite,
					inS: c.inS,
					outS: c.outS,
					crop: c.crop,
					tags: c.tags.map((t) => {
						const a = actionOf.get(t.actionId);
						return { playerId: t.playerId, playerName: t.playerName, actionKey: a?.key ?? '', padBeforeS: a?.padBeforeS ?? null, padAfterS: a?.padAfterS ?? null };
					}),
					tagRows: c.tags.map((t) => ({ ...t, points: t.points ?? null }))
				})
			)
	);
}

/** What a reel with `spec` would render right now: its clips with padded spans, its length, and its default name. */
export async function previewReel(spec: ReelSpec) {
	const { lines, removed } = reelLines(spec, await reelCandidates());
	return {
		lines,
		removed,
		durationS: reelDuration(lines, spec.titleS),
		name: reelName(spec.filter, known()),
		dates: reelDates(lines.map((l) => l.clip.sessionDate))
	};
}

/** A reel's columns that come from its spec: the fill that made its lines, and the render options. */
function specColumns(spec: ReelSpec) {
	return {
		filter: spec.filter,
		padBeforeS: spec.padBeforeS,
		padAfterS: spec.padAfterS,
		order: spec.order,
		audio: spec.audio,
		titleS: spec.titleS,
		musicPath: spec.musicPath,
		musicGain: spec.musicGain,
		originalGain: spec.originalGain,
		musicStartS: spec.musicStartS
	};
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Replaces a reel's lines in order, and clears the count of lines it lost. */
function writeLines(tx: Tx, reelId: number, lines: readonly Line[]) {
	tx.delete(reelClips).where(eq(reelClips.reelId, reelId)).run();
	if (lines.length) tx.insert(reelClips).values(lines.map((l, position) => ({ reelId, clipId: l.clipId, position, inS: l.inS, outS: l.outS, crop: l.crop }))).run();
	tx.update(reels).set({ lostLines: 0 }).where(eq(reels.id, reelId)).run();
}

/** The lines `spec` fills a timeline with: the matching clips in order, each padded and framed as its clip is. */
async function fillLines(spec: ReelSpec): Promise<Line[]> {
	return reelLines(spec, await reelCandidates()).lines.map(clipLine);
}

/** A reel's lines in order. */
export function linesOf(reelId: number): Line[] {
	return db()
		.select({ clipId: reelClips.clipId, inS: reelClips.inS, outS: reelClips.outS, crop: reelClips.crop })
		.from(reelClips)
		.where(eq(reelClips.reelId, reelId))
		.orderBy(asc(reelClips.position))
		.all();
}

/** A reel with its lines, as the Highlights page opens it. */
export function reelWithLines(reelId: number) {
	const reel = db().select().from(reels).where(eq(reels.id, reelId)).get();
	return reel ? { ...reel, lines: linesOf(reelId) } : null;
}

export type OpenReel = NonNullable<ReturnType<typeof reelWithLines>>;

/** The reel a route's `[id]` names, with its lines. With `draft`, only a draft will do. */
export function findReel(id: string, draft = false): OpenReel {
	const reel = reelWithLines(Number(id));
	if (!reel) error(404, 'No such reel');
	if (draft && reel.status !== 'draft') error(400, 'Only a draft can change. Edit a copy instead.');
	return reel;
}

/**
 * Saves a draft reel with `spec`, its lines filled from the clips the spec matches. An empty
 * `name` stays empty, and the reel takes its default name from its filter when it is queued.
 */
export async function createDraft(name: string, spec: ReelSpec): Promise<number> {
	const lines = await fillLines(spec);
	return db().transaction((tx) => {
		const id = tx.insert(reels).values({ name: name.trim(), ...specColumns(spec), status: 'draft' }).returning({ id: reels.id }).get().id;
		writeLines(tx, id, lines);
		return id;
	});
}

/** Fills a draft's lines again from `spec`, and saves its filter, order, and padding as the fill. */
export async function fillDraft(reelId: number, spec: ReelSpec): Promise<void> {
	const lines = await fillLines(spec);
	db().transaction((tx) => {
		tx.update(reels).set({ filter: spec.filter, order: spec.order, padBeforeS: spec.padBeforeS, padAfterS: spec.padAfterS }).where(eq(reels.id, reelId)).run();
		writeLines(tx, reelId, lines);
	});
}

/** Saves a draft's padding and pads every line again from its clip (`repadLines`), replacing hand trims. */
export async function repadDraft(reelId: number, pad: Padding): Promise<void> {
	const clipOf = new Map((await reelCandidates()).map((c) => [c.id, c]));
	db().transaction((tx) => {
		tx.update(reels).set(pad).where(eq(reels.id, reelId)).run();
		writeLines(tx, reelId, repadLines(linesOf(reelId), (id) => clipOf.get(id), pad));
	});
}

/** Replaces a draft's lines. */
export function saveLines(reelId: number, lines: readonly Line[]): void {
	db().transaction((tx) => writeLines(tx, reelId, lines));
}

/** Each line's clip's source, which bounds the line. A deleted clip has none. */
export function lineSources(clipIds: readonly number[]): Map<number, LineSource> {
	if (clipIds.length === 0) return new Map();
	return new Map(
		db()
			.select({ clipId: clips.id, durationS: sources.durationS, fps: sources.fps })
			.from(clips)
			.innerJoin(sources, eq(sources.id, clips.sourceId))
			.where(inArray(clips.id, [...clipIds]))
			.all()
			.map((r) => [r.clipId, { durationS: r.durationS, fps: r.fps }])
	);
}

/** Saves a draft's name and render options. */
export function updateDraft(reelId: number, name: string, spec: ReelSpec): void {
	const { audio, titleS, musicPath, musicGain, originalGain, musicStartS } = specColumns(spec);
	db().update(reels).set({ name: name.trim(), audio, titleS, musicPath, musicGain, originalGain, musicStartS }).where(eq(reels.id, reelId)).run();
}

/** The files a reel's lines cut from that are not on this disk (`offlineFiles`). */
export function offlineFilesOf(reel: OpenReel): string[] {
	if (reel.lines.length === 0) return [];
	const rows = db()
		.select({ clipId: clips.id, fileName: sources.fileName, missing: sources.missing })
		.from(clips)
		.innerJoin(sources, eq(sources.id, clips.sourceId))
		.where(inArray(clips.id, reel.lines.map((l) => l.clipId)))
		.all();
	return offlineFiles(reel.lines, new Map(rows.map((r) => [r.clipId, { fileName: r.fileName, offline: r.missing === 'gone' }])));
}

/** Queues a draft's render. Its lines are the snapshot it renders, and an empty name becomes the default from its filter. */
export function queueDraft(reel: OpenReel): void {
	db()
		.update(reels)
		.set({ status: 'queued', name: reel.name || reelName(reel.filter, known()), progress: 0, error: null })
		.where(eq(reels.id, reel.id))
		.run();
}

/** A new draft with a reel's lines, fill, and options, named "<name> 2" or the next free number. */
export function copyReel(reel: OpenReel): number {
	const taken = db().select({ name: reels.name }).from(reels).all().map((r) => r.name);
	return db().transaction((tx) => {
		const id = tx
			.insert(reels)
			.values({ name: copyName(reel.name, taken), ...specColumns(reelSpecOf(reel)), status: 'draft' })
			.returning({ id: reels.id })
			.get().id;
		writeLines(tx, id, reel.lines);
		return id;
	});
}

/**
 * Counts, on each draft that has these clips as lines, the lines their deletion takes with it, so
 * the draft's timeline can say so. Call it before deleting clips or their video.
 */
export function noteLostLines(tx: Tx | Db, clipIds: readonly number[]): void {
	if (clipIds.length === 0) return;
	const lost = sql`(SELECT count(*) FROM ${reelClips} WHERE ${reelClips.reelId} = ${reels.id} AND ${inArray(reelClips.clipId, [...clipIds])})`;
	tx.update(reels)
		.set({ lostLines: sql`${reels.lostLines} + ${lost}` })
		.where(and(eq(reels.status, 'draft'), sql`${lost} > 0`))
		.run();
}

/** Every reel, newest first, with how many clips its snapshot holds. */
export function listReels() {
	return db()
		.select({ reel: reels, clips: count(reelClips.clipId) })
		.from(reels)
		.leftJoin(reelClips, eq(reelClips.reelId, reels.id))
		.groupBy(reels.id)
		.orderBy(desc(reels.id))
		.all()
		.map((r) => ({ ...r.reel, clips: r.clips }));
}

/** Every reel as the Highlights page shows it: the running render's progress and the clip it is on, and each upload's state. */
export function liveReels() {
	const now = running();
	const uploads = uploadStates();
	return listReels().map((r) => ({
		...r,
		...(now?.kind === 'reel' && now.id === r.id ? { status: 'rendering' as const, progress: now.fraction, part: now.part, parts: now.parts } : {}),
		upload: uploads.get(r.id) ?? null
	}));
}

export type LiveReel = ReturnType<typeof liveReels>[number];
