import { error, redirect } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { join } from 'node:path';
import { clips, db, exports, gyms, sessions } from '$lib/server/db/index';
import { library } from '$lib/server/library';
import { sessionClips, sessionOverview } from '$lib/server/queries';
import { isSessionDate, sessionUrl } from '$lib/sessions';
import type { Actions, PageServerLoad } from './$types';

/** The session of `params.date`. A number is an old session id, which redirects to its date. */
function find(param: string) {
	if (/^\d+$/.test(param)) {
		const old = db().select({ date: sessions.date }).from(sessions).where(eq(sessions.id, Number(param))).get();
		if (old) redirect(308, sessionUrl(old.date));
	}
	const session = isSessionDate(param) ? db().select().from(sessions).where(eq(sessions.date, param)).get() : undefined;
	if (!session) error(404, 'No such session');
	return session;
}

export const load: PageServerLoad = async ({ params }) => {
	const [session] = await sessionOverview(find(params.date).id);
	return {
		session,
		clips: sessionClips(session.id, session.videos.map((v) => v.id)),
		exports: db()
			.select({ id: exports.id, clipId: exports.clipId, path: exports.path, mode: exports.mode, createdAt: exports.createdAt })
			.from(exports)
			.innerJoin(clips, eq(clips.id, exports.clipId))
			.where(eq(clips.sessionId, session.id))
			.all(),
		folder: join(library().clips, session.date),
		gyms: db().select().from(gyms).orderBy(asc(gyms.name)).all()
	};
};

const optional = (form: FormData, key: string) => Number(form.get(key)) || null;

export const actions: Actions = {
	save: async ({ request, params }) => {
		const form = await request.formData();
		db().update(sessions)
			.set({ gymId: optional(form, 'gymId'), notes: String(form.get('notes') ?? '').trim() || null })
			.where(eq(sessions.id, find(params.date).id))
			.run();
		return { saved: true };
	}
};
