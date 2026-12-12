import { error, fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { clips, db, exports, gyms, sessions } from '$lib/server/db/index';
import { exportFolder } from '$lib/exportName';
import { library } from '$lib/server/library';
import { sessionClips, sessionSources } from '$lib/server/queries';
import { join } from 'node:path';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const session = db().select().from(sessions).where(eq(sessions.id, Number(params.id))).get();
	if (!session) error(404, 'No such session');
	const sources = sessionSources(session.id);
	return {
		session,
		sources,
		clips: sessionClips(session.id, sources.map((s) => s.id)),
		exports: db()
			.select({ id: exports.id, clipId: exports.clipId, path: exports.path, mode: exports.mode, createdAt: exports.createdAt })
			.from(exports)
			.innerJoin(clips, eq(clips.id, exports.clipId))
			.where(eq(clips.sessionId, session.id))
			.all(),
		folder: join(library().clips, exportFolder(session)),
		gyms: db().select().from(gyms).orderBy(asc(gyms.name)).all()
	};
};

const optional = (form: FormData, key: string) => Number(form.get(key)) || null;

export const actions: Actions = {
	save: async ({ request, params }) => {
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		if (!name) return fail(400, { error: 'A session needs a name.' });
		db().update(sessions)
			.set({
				name,
				gymId: optional(form, 'gymId'),
				notes: String(form.get('notes') ?? '').trim() || null
			})
			.where(eq(sessions.id, Number(params.id)))
			.run();
		return { saved: true };
	}
};
