import { firstName } from '$lib/clips';
import { db, sources } from '$lib/server/db/index';
import { clipCards } from '$lib/server/queries';
import { known } from '$lib/server/reels';
import type { PageServerLoad } from './$types';

/** Every clip, and what the filter chips name. The page reads its filter from the URL itself. */
export const load: PageServerLoad = async () => {
	const k = known();
	return {
		clips: await clipCards(),
		sessions: k.sessions,
		players: k.players.map((p) => ({ ...p, first: firstName(p.name) })),
		actions: k.actions.map(({ key, label }) => ({ key, label })),
		videos: db().select({ id: sources.id, fileName: sources.fileName }).from(sources).all()
	};
};
