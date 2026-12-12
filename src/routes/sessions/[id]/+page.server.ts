import { error, fail } from '@sveltejs/kit';
import { asc, desc, eq } from 'drizzle-orm';
import { join } from 'node:path';
import { exportFolder } from '$lib/exportName';
import { clips, db, exports, gyms, sessions } from '$lib/server/db/index';
import { library } from '$lib/server/library';
import { sessionClips, sessionOverview } from '$lib/server/queries';
import { isSessionDate, sessionName } from '$lib/sessions';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const stored = db().select().from(sessions).where(eq(sessions.id, Number(params.id))).get();
	if (!stored) error(404, 'No such session');
	const [session] = await sessionOverview(stored.id);
	return {
		session,
		clips: sessionClips(session.id, session.videos.map((v) => v.id)),
		exports: db()
			.select({ id: exports.id, clipId: exports.clipId, path: exports.path, mode: exports.mode, createdAt: exports.createdAt })
			.from(exports)
			.innerJoin(clips, eq(clips.id, exports.clipId))
			.where(eq(clips.sessionId, session.id))
			.all(),
		folder: join(library().clips, exportFolder(stored)),
		gyms: db().select().from(gyms).orderBy(asc(gyms.name)).all(),
		sessions: db()
			.select()
			.from(sessions)
			.orderBy(desc(sessions.date), desc(sessions.id))
			.all()
			.map((s) => ({ id: s.id, name: sessionName(s) }))
	};
};

const optional = (form: FormData, key: string) => Number(form.get(key)) || null;

export const actions: Actions = {
	/** The session's date, gym, and notes. The camera's clock can be wrong, so the date is the user's to fix. */
	save: async ({ request, params }) => {
		const form = await request.formData();
		const date = String(form.get('date') ?? '');
		if (!isSessionDate(date)) return fail(400, { error: 'Pick a date.' });
		db().update(sessions)
			.set({ date, gymId: optional(form, 'gymId'), notes: String(form.get('notes') ?? '').trim() || null })
			.where(eq(sessions.id, Number(params.id)))
			.run();
		return { saved: true };
	}
};
