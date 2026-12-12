import { asc, desc } from 'drizzle-orm';
import { reelDates, reelDuration, reelLines, reelName, type Known, type ReelCandidate, type ReelSpec } from '../reels.ts';
import { actions, db, players, sessions } from './db/index.ts';
import { sessionOverview } from './queries.ts';

/** The sessions, players, and actions a reel's name and filter chips draw on. */
export function known(): Known {
	return {
		sessions: db().select({ id: sessions.id, name: sessions.name }).from(sessions).orderBy(desc(sessions.startsAt)).all(),
		players: db().select({ id: players.id, name: players.name }).from(players).orderBy(asc(players.name)).all(),
		actions: db().select({ key: actions.key, label: actions.label }).from(actions).orderBy(asc(actions.sort), asc(actions.id)).all()
	};
}

/** Every clip in the library as a reel candidate, with what the Highlights page shows beside it. */
export async function reelCandidates() {
	const keyOf = new Map(db().select({ id: actions.id, key: actions.key }).from(actions).all().map((a) => [a.id, a.key]));
	return (await sessionOverview()).flatMap((s) =>
		s.videos.flatMap((v) =>
			v.clips.map(
				(c): ReelCandidate & { sessionName: string; fileName: string; sprite: typeof v.sprite } => ({
					id: c.id,
					sessionId: s.id,
					sessionStart: s.startsAt,
					sessionName: s.name,
					n: c.n,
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
		)
	);
}

/** What a reel with `spec` would render right now: its clips with padded spans, its length, and its default name. */
export async function previewReel(spec: ReelSpec) {
	const { lines, removed } = reelLines(spec, await reelCandidates());
	return {
		lines,
		removed,
		durationS: reelDuration(lines, spec.titleCard),
		name: reelName(spec.filter, known()),
		dates: reelDates(lines.map((l) => l.clip.sessionStart))
	};
}
