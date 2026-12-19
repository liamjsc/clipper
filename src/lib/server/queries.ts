import { asc, desc, eq, inArray, isNotNull, max } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import type { ClipCard } from '../clipFilter.ts';
import { sortClips } from '../clips.ts';
import type { SpriteIndex } from '../ffmpeg.ts';
import { groupSessions, type FactTag } from '../facts.ts';
import { sessionName } from '../sessions.ts';
import { orderSources } from '../sources.ts';
import { actions, clips, clipTags, db, gyms, players, sessions, sources, type Clip, type ClipTag, type Source } from './db/index.ts';

export type TagView = ClipTag & { actionLabel: string; playerName: string | null };
export type ClipView = Clip & { tags: TagView[] };

export function sessionSources(sessionId: number) {
	return orderSources(db().select().from(sources).where(eq(sources.sessionId, sessionId)).all());
}

export function sessionClips(sessionId: number, sourceOrder: number[]): ClipView[] {
	const rows = db().select().from(clips).where(eq(clips.sessionId, sessionId)).all();
	const tags = rows.length
		? db()
				.select({ tag: clipTags, actionLabel: actions.label, playerName: players.name })
				.from(clipTags)
				.innerJoin(actions, eq(actions.id, clipTags.actionId))
				.leftJoin(players, eq(players.id, clipTags.playerId))
				.where(
					inArray(
						clipTags.clipId,
						rows.map((c) => c.id)
					)
				)
				.orderBy(asc(clipTags.id))
				.all()
		: [];
	return sortClips(rows, sourceOrder).map((c) => ({
		...c,
		tags: tags.filter((t) => t.tag.clipId === c.id).map((t) => ({ ...t.tag, actionLabel: t.actionLabel, playerName: t.playerName }))
	}));
}

/**
 * Every player who has a tag in the library, most recently tagged first. Tag ids only grow, so the
 * newest tag is the one with the highest id.
 */
export function recentPlayerIds(): number[] {
	return db()
		.select({ playerId: clipTags.playerId })
		.from(clipTags)
		.where(isNotNull(clipTags.playerId))
		.groupBy(clipTags.playerId)
		.orderBy(desc(max(clipTags.id)))
		.all()
		.map((r) => r.playerId!);
}

/** The sprite index of a source whose proxy is ready. Its first tile is the source's thumbnail. */
async function spriteOf(source: Source): Promise<SpriteIndex | null> {
	if (source.proxyStatus !== 'ready' || !source.thumbsPath) return null;
	const json = await readFile(source.thumbsPath.replace(/\.jpg$/, '.json'), 'utf8').catch(() => null);
	return json ? (JSON.parse(json) as SpriteIndex) : null;
}

/**
 * Every session (or just `sessionId`) newest first, with its name and its gym's name, its videos
 * and their sprites, every clip with its name, and the facts of each video and session
 * (`groupSessions`).
 */
export async function sessionOverview(sessionId?: number) {
	const where = sessionId === undefined ? undefined : eq(sessions.id, sessionId);
	const rows = db()
		.select({ session: sessions, gym: gyms.name })
		.from(sessions)
		.leftJoin(gyms, eq(gyms.id, sessions.gymId))
		.where(where)
		.all()
		.map((r) => ({ ...r.session, name: sessionName(r.session), gym: r.gym }));
	const ids = rows.map((r) => r.id);
	const allSources = db().select().from(sources).where(inArray(sources.sessionId, ids)).all();
	const withSprites = await Promise.all(allSources.map(async (s) => ({ ...s, sprite: await spriteOf(s) })));
	const allClips = db()
		.select({ id: clips.id, sessionId: clips.sessionId, sourceId: clips.sourceId, inS: clips.inS, outS: clips.outS, crop: clips.crop })
		.from(clips)
		.where(inArray(clips.sessionId, ids))
		.all();
	const tags: FactTag[] = db()
		.select({
			id: clipTags.id,
			clipId: clipTags.clipId,
			actionId: clipTags.actionId,
			actionLabel: actions.label,
			playerId: clipTags.playerId,
			playerName: players.name,
			points: clipTags.points
		})
		.from(clipTags)
		.innerJoin(actions, eq(actions.id, clipTags.actionId))
		.leftJoin(players, eq(players.id, clipTags.playerId))
		.innerJoin(clips, eq(clips.id, clipTags.clipId))
		.where(inArray(clips.sessionId, ids))
		.all();
	return groupSessions(rows, withSprites, allClips, tags);
}

/** Every clip in the library as the Clips page's card, newest session first and each session in clip order. */
export async function clipCards(): Promise<ClipCard[]> {
	const keyOf = new Map(
		db()
			.select({ id: actions.id, key: actions.key })
			.from(actions)
			.all()
			.map((a) => [a.id, a.key])
	);
	return (await sessionOverview()).flatMap((s) =>
		s.videos
			.flatMap((v) => v.clips.map((c) => ({ v, c })))
			.map(({ v, c }, order) => ({
				id: c.id,
				n: c.n,
				name: c.name,
				title: c.title,
				sessionId: s.id,
				sessionDate: s.date,
				order,
				sourceId: v.id,
				fileName: v.fileName,
				fps: v.fps,
				sourceDurationS: v.durationS,
				inS: c.inS,
				outS: c.outS,
				crop: c.crop,
				sprite: v.sprite,
				state: v.state,
				playable: v.playable,
				tags: c.tags.map((t) => ({ playerId: t.playerId, playerName: t.playerName, actionKey: keyOf.get(t.actionId) ?? '', actionLabel: t.actionLabel }))
			}))
	);
}

export type SessionOverview = Awaited<ReturnType<typeof sessionOverview>>[number];
export type VideoOverview = SessionOverview['videos'][number];
