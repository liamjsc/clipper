import { error } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { SpriteIndex } from '$lib/ffmpeg';
import { actions, db, players, sessions, sources as sourcesTable } from '$lib/server/db/index';
import { pump } from '$lib/server/jobs';
import { recentPlayerIds, sessionClips, sessionSources } from '$lib/server/queries';
import { sessionName } from '$lib/sessions';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const found = db().select().from(sourcesTable).where(sql`${sourcesTable.fileName} = ${params.name} COLLATE NOCASE`).get();
	if (!found) error(404, `No video named ${params.name}`);
	const session = db().select().from(sessions).where(eq(sessions.id, found.sessionId)).get()!;
	const sources = sessionSources(session.id);
	let source = sources.find((s) => s.id === found.id)!;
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
		session: { ...session, name: sessionName(session) },
		source,
		sources: sources.map(({ id, fileName, chapterGroup, chapterIndex, proxyStatus, durationS, fps, zoomDefaults }) => ({
			id,
			fileName,
			chapterGroup,
			chapterIndex,
			proxyStatus,
			durationS,
			fps,
			zoomDefaults
		})),
		sprite,
		clips: sessionClips(session.id, sources.map((s) => s.id)),
		players: db().select().from(players).all(),
		recent: recentPlayerIds(),
		actions: db().select().from(actions).orderBy(asc(actions.sort), asc(actions.id)).all()
	};
};
