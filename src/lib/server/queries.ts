import { asc, eq, inArray } from 'drizzle-orm';
import { sortClips } from '../clips.ts';
import { orderSources } from '../sources.ts';
import { clips, clipTags, db, players, sources, type Clip, type ClipTag } from './db/index.ts';

export type TagView = ClipTag & { playerName: string | null };
export type ClipView = Clip & { tags: TagView[] };

export function gameSources(gameId: number) {
	return orderSources(db().select().from(sources).where(eq(sources.gameId, gameId)).all());
}

export function gameClips(gameId: number, sourceOrder: number[]): ClipView[] {
	const rows = db().select().from(clips).where(eq(clips.gameId, gameId)).all();
	const tags = rows.length
		? db()
				.select({ tag: clipTags, playerName: players.name })
				.from(clipTags)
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
		tags: tags.filter((t) => t.tag.clipId === c.id).map((t) => ({ ...t.tag, playerName: t.playerName }))
	}));
}
