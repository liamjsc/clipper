import { asc, count, desc, eq } from 'drizzle-orm';
import { reelDates, reelDuration, reelLines, reelName, type Known, type ReelCandidate, type ReelSpec } from '../reels.ts';
import { sessionName } from '../sessions.ts';
import { actions, db, gyms, players, reelClips, reels, sessions } from './db/index.ts';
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
		actions: db().select({ key: actions.key, label: actions.label }).from(actions).orderBy(asc(actions.sort), asc(actions.id)).all()
	} satisfies Known;
}

/** Every clip in the library as a reel candidate, with what the Highlights page shows beside it. */
export async function reelCandidates() {
	const keyOf = new Map(db().select({ id: actions.id, key: actions.key }).from(actions).all().map((a) => [a.id, a.key]));
	return (await sessionOverview()).flatMap((s) =>
		s.videos
			.flatMap((v) => v.clips.map((c) => ({ v, c })))
			.map(
				({ v, c }, order): ReelCandidate & { fileName: string; sprite: typeof v.sprite } => ({
					id: c.id,
					sessionId: s.id,
					sessionDate: s.date,
					order,
					name: c.name,
					sourceId: v.id,
					sourceDurationS: v.durationS,
					sourceFps: v.fps,
					fileName: v.fileName,
					sprite: v.sprite,
					inS: c.inS,
					outS: c.outS,
					tags: c.tags.map((t) => ({ playerId: t.playerId, playerName: t.playerName, actionKey: keyOf.get(t.actionId) ?? '' }))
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

/**
 * Saves a reel (a new one, or `id` again) with `spec`, snapshots the clips and padded spans it
 * renders, and queues it. Re-rendering takes a fresh snapshot from the filter.
 */
export async function queueReel(name: string, spec: ReelSpec, id?: number): Promise<{ id: number } | { error: string; status: number }> {
	const { lines } = reelLines(spec, await reelCandidates());
	if (lines.length === 0) return { error: 'No clips match this filter.', status: 400 };
	const values = {
		name: name.trim() || reelName(spec.filter, known()),
		filter: spec.filter,
		padBeforeS: spec.padBeforeS,
		padAfterS: spec.padAfterS,
		order: spec.order,
		audio: spec.audio,
		titleS: spec.titleS,
		musicPath: spec.musicPath,
		musicGain: spec.musicGain,
		originalGain: spec.originalGain,
		status: 'queued' as const,
		progress: 0,
		error: null
	};
	return db().transaction((tx) => {
		let reelId = id;
		if (reelId === undefined) reelId = tx.insert(reels).values(values).returning({ id: reels.id }).get().id;
		else if (tx.update(reels).set(values).where(eq(reels.id, reelId)).run().changes === 0) return { error: 'No such reel', status: 404 };
		tx.delete(reelClips).where(eq(reelClips.reelId, reelId)).run();
		tx.insert(reelClips)
			.values(lines.map((l, position) => ({ reelId: reelId!, clipId: l.clip.id, position, inS: l.inS, outS: l.outS })))
			.run();
		return { id: reelId };
	});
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
