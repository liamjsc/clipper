import { error } from '@sveltejs/kit';
import { asc, desc, eq } from 'drizzle-orm';
import { join } from 'node:path';
import { exportFolder } from '$lib/exportName';
import { clips, db, exports, gyms, sessions } from '$lib/server/db/index';
import { library } from '$lib/server/library';
import { sessionClips, sessionOverview } from '$lib/server/queries';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const [session] = await sessionOverview(Number(params.id));
	if (!session) error(404, 'No such session');
	return {
		session,
		clips: sessionClips(session.id, session.videos.map((v) => v.id)),
		exports: db()
			.select({ id: exports.id, clipId: exports.clipId, path: exports.path, mode: exports.mode, createdAt: exports.createdAt })
			.from(exports)
			.innerJoin(clips, eq(clips.id, exports.clipId))
			.where(eq(clips.sessionId, session.id))
			.all(),
		folder: join(library().clips, exportFolder(session)),
		gyms: db().select().from(gyms).orderBy(asc(gyms.name)).all(),
		sessions: db().select({ id: sessions.id, name: sessions.name }).from(sessions).orderBy(desc(sessions.startsAt)).all()
	};
};

const optional = (form: FormData, key: string) => Number(form.get(key)) || null;

export const actions: Actions = {
	save: async ({ request, params }) => {
		const form = await request.formData();
		db().update(sessions)
			.set({ gymId: optional(form, 'gymId'), notes: String(form.get('notes') ?? '').trim() || null })
			.where(eq(sessions.id, Number(params.id)))
			.run();
		return { saved: true };
	}
};
