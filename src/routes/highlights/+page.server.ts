import { redirect } from '@sveltejs/kit';
import { firstName } from '$lib/clips';
import { ALL_CLIPS, DEFAULT_SPEC, reelSpecOf } from '$lib/reels';
import { library } from '$lib/server/library';
import { listSongs } from '$lib/server/music';
import { recentPlayerIds } from '$lib/server/queries';
import { createDraft, known, liveReels, previewReel, reelCandidates, reelWithLines } from '$lib/server/reels';
import { readSettings, SETTINGS_FILE } from '$lib/server/settings';
import { connection } from '$lib/server/youtube';
import type { PageServerLoad } from './$types';

/**
 * `?reel=<id>` opens a reel. `?session=<id>`, `?player=<id>`, and `?action=<key>` (each repeatable)
 * fill a new draft with those chips picked and open it, which is how Create highlight and the
 * session buttons link here. The redirect keeps a reload from making another draft.
 */
export const load: PageServerLoad = async ({ url }) => {
	const ids = (key: string) => url.searchParams.getAll(key).map(Number).filter((n) => Number.isInteger(n) && n > 0);
	const k = known();
	const actionKeys = url.searchParams
		.getAll('action')
		.map((key) => key.toLowerCase())
		.filter((key) => k.actions.some((a) => a.key === key));
	const [reelId] = ids('reel');
	if (reelId === undefined && (ids('session').length || ids('player').length || actionKeys.length)) {
		const id = await createDraft('', { ...DEFAULT_SPEC, filter: { ...ALL_CLIPS, sessionIds: ids('session'), playerIds: ids('player'), actionKeys } });
		redirect(303, `/highlights?reel=${id}`);
	}
	const open = reelId === undefined ? null : reelWithLines(reelId);
	const spec = open ? reelSpecOf(open) : DEFAULT_SPEC;

	const candidates = await reelCandidates();
	const clipsWith = (has: (t: (typeof candidates)[number]['tags'][number]) => boolean) => candidates.filter((c) => c.tags.some(has)).length;
	return {
		sessions: k.sessions.map((s) => ({ ...s, clips: candidates.filter((c) => c.sessionId === s.id).length })),
		players: k.players.map((p) => ({ ...p, first: firstName(p.name), clips: clipsWith((t) => t.playerId === p.id) })),
		actions: k.actions.map((a) => ({ ...a, clips: clipsWith((t) => t.actionKey === a.key) })),
		total: candidates.length,
		spec,
		open,
		clips: candidates,
		recent: recentPlayerIds(),
		preview: await previewReel(spec),
		reels: liveReels(),
		songs: await listSongs(library()),
		youtube: connection(),
		/** The open library's Scoreboard preset, and whether there is a settings file to save one in. */
		scoreboard: readSettings().crop?.scoreboard?.[library().root] ?? null,
		canSaveScoreboard: SETTINGS_FILE !== null
	};
};
