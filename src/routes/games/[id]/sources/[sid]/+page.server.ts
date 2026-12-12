import { error } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { SpriteIndex } from '$lib/ffmpeg';
import { actions, db, games, players, sources as sourcesTable } from '$lib/server/db/index';
import { pump } from '$lib/server/jobs';
import { gameClips, gameSources } from '$lib/server/queries';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const game = db().select().from(games).where(eq(games.id, Number(params.id))).get();
	if (!game) error(404, 'No such game');
	const sources = gameSources(game.id);
	let source = sources.find((s) => s.id === Number(params.sid));
	if (!source) error(404, 'No such source in this game');
	const files = [source.proxyPath, source.thumbsPath, source.thumbsPath?.replace(/\.jpg$/, '.json')];
	if (source.proxyStatus === 'ready' && !files.every((f) => f && existsSync(f))) {
		db().update(sourcesTable).set({ proxyStatus: 'pending' }).where(eq(sourcesTable.id, source.id)).run();
		source = { ...source, proxyStatus: 'pending' };
		pump();
	}
	const sprite =
		source.proxyStatus === 'ready' && source.thumbsPath
			? {
					url: `/media/thumbs/${source.id}`,
					index: JSON.parse(await readFile(source.thumbsPath.replace(/\.jpg$/, '.json'), 'utf8')) as SpriteIndex
				}
			: null;
	return {
		game,
		source,
		sources: sources.map(({ id, fileName, chapterGroup, chapterIndex, proxyStatus, durationS, fps }) => ({
			id,
			fileName,
			chapterGroup,
			chapterIndex,
			proxyStatus,
			durationS,
			fps
		})),
		sprite,
		clips: gameClips(game.id, sources.map((s) => s.id)),
		players: db().select().from(players).all(),
		actions: db().select().from(actions).orderBy(asc(actions.sort), asc(actions.id)).all()
	};
};
