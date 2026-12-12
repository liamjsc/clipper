import { fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { db, gyms, players, teams } from '$lib/server/db/index';
import { parsePlayer, savePlayer } from '$lib/server/players';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	players: db().select().from(players).orderBy(asc(players.name)).all(),
	teams: db().select().from(teams).orderBy(asc(teams.name)).all(),
	gyms: db().select().from(gyms).orderBy(asc(gyms.name)).all()
});

const idOf = (form: FormData) => Number(form.get('id')) || undefined;
const nameOf = (form: FormData) => String(form.get('name') ?? '').trim();

export const actions: Actions = {
	savePlayer: async ({ request }) => {
		const form = await request.formData();
		savePlayer(parsePlayer(Object.fromEntries(form)), idOf(form));
	},
	deletePlayer: async ({ request }) => {
		const id = idOf(await request.formData());
		if (id) db().delete(players).where(eq(players.id, id)).run();
	},
	saveTeam: async ({ request }) => {
		const form = await request.formData();
		const name = nameOf(form);
		if (!name) return fail(400, { error: 'A team needs a name.' });
		const id = idOf(form);
		if (id) db().update(teams).set({ name }).where(eq(teams.id, id)).run();
		else db().insert(teams).values({ name }).run();
	},
	deleteTeam: async ({ request }) => {
		const id = idOf(await request.formData());
		if (id) db().delete(teams).where(eq(teams.id, id)).run();
	},
	saveGym: async ({ request }) => {
		const form = await request.formData();
		const name = nameOf(form);
		if (!name) return fail(400, { error: 'A gym needs a name.' });
		const id = idOf(form);
		if (id) db().update(gyms).set({ name }).where(eq(gyms.id, id)).run();
		else db().insert(gyms).values({ name }).run();
	},
	deleteGym: async ({ request }) => {
		const id = idOf(await request.formData());
		if (id) db().delete(gyms).where(eq(gyms.id, id)).run();
	}
};
