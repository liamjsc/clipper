import { eq } from 'drizzle-orm';
import { firstName } from '$lib/clips';
import { ALL_CLIPS, DEFAULT_SPEC, reelSpecOf, type ReelSpec } from '$lib/reels';
import { db, reels } from '$lib/server/db/index';
import { library } from '$lib/server/library';
import { listSongs } from '$lib/server/music';
import { recentPlayerIds } from '$lib/server/queries';
import { known, liveReels, previewReel, reelCandidates, reelWithLines } from '$lib/server/reels';
import { connection } from '$lib/server/youtube';
import type { PageServerLoad } from './$types';

/**
 * `?reel=<id>` opens a saved reel. `?session=<id>` and `?player=<id>` (each repeatable) start a
 * new one with those chips picked, which is how the session and player buttons link here.
 */
export const load: PageServerLoad = async ({ url }) => {
	const ids = (key: string) => url.searchParams.getAll(key).map(Number).filter((n) => Number.isInteger(n) && n > 0);
	const reel = ids('reel').length ? db().select().from(reels).where(eq(reels.id, ids('reel')[0])).get() : undefined;
	const spec: ReelSpec = reel ? reelSpecOf(reel) : { ...DEFAULT_SPEC, filter: { ...ALL_CLIPS, sessionIds: ids('session'), playerIds: ids('player') } };

	const candidates = await reelCandidates();
	const clipsWith = (has: (t: (typeof candidates)[number]['tags'][number]) => boolean) => candidates.filter((c) => c.tags.some(has)).length;
	const k = known();
	return {
		sessions: k.sessions.map((s) => ({ ...s, clips: candidates.filter((c) => c.sessionId === s.id).length })),
		players: k.players.map((p) => ({ ...p, first: firstName(p.name), clips: clipsWith((t) => t.playerId === p.id) })),
		actions: k.actions.map((a) => ({ ...a, clips: clipsWith((t) => t.actionKey === a.key) })),
		total: candidates.length,
		spec,
		name: reel?.name ?? '',
		current: reel?.id ?? null,
		open: reel ? reelWithLines(reel.id) : null,
		clips: candidates,
		recent: recentPlayerIds(),
		preview: await previewReel(spec),
		reels: liveReels(),
		songs: await listSongs(library()),
		youtube: connection()
	};
};
