import { desc } from 'drizzle-orm';
import { db, sessions } from '$lib/server/db/index';
import { footageView } from '$lib/server/footage';
import { checkTools } from '$lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	...footageView(checkTools()),
	sessions: db().select({ id: sessions.id, name: sessions.name, startsAt: sessions.startsAt }).from(sessions).orderBy(desc(sessions.startsAt)).all()
});
