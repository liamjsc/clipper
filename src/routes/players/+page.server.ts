import { fail } from '@sveltejs/kit';
import { asc, count, eq, max, ne } from 'drizzle-orm';
import { parseAction } from '$lib/actions';
import { actions as actionsTable, clipTags, db, gyms, players } from '$lib/server/db/index';
import { parsePlayer, savePlayer } from '$lib/server/players';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	players: db().select().from(players).orderBy(asc(players.name)).all(),
	actions: db()
		.select({
			id: actionsTable.id,
			key: actionsTable.key,
			label: actionsTable.label,
			padBeforeS: actionsTable.padBeforeS,
			padAfterS: actionsTable.padAfterS,
			tags: count(clipTags.id)
		})
		.from(actionsTable)
		.leftJoin(clipTags, eq(clipTags.actionId, actionsTable.id))
		.groupBy(actionsTable.id)
		.orderBy(asc(actionsTable.sort), asc(actionsTable.id))
		.all(),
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
	saveAction: async ({ request }) => {
		const form = await request.formData();
		const id = idOf(form);
		const others = db()
			.select()
			.from(actionsTable)
			.where(id ? ne(actionsTable.id, id) : undefined)
			.all();
		const parsed = parseAction(Object.fromEntries(form), others);
		if ('error' in parsed) return fail(400, { error: parsed.error });
		if (id) {
			db().update(actionsTable).set(parsed).where(eq(actionsTable.id, id)).run();
		} else {
			const last = db().select({ sort: max(actionsTable.sort) }).from(actionsTable).get()?.sort ?? 0;
			db().insert(actionsTable).values({ ...parsed, sort: last + 1 }).run();
		}
	},
	deleteAction: async ({ request }) => {
		const id = idOf(await request.formData());
		if (!id) return;
		const action = db().select().from(actionsTable).where(eq(actionsTable.id, id)).get();
		if (!action) return;
		const tags = db().select({ n: count() }).from(clipTags).where(eq(clipTags.actionId, id)).get()?.n ?? 0;
		if (tags) return fail(400, { error: `${action.label} is on ${tags} ${tags === 1 ? 'tag' : 'tags'}. Remove them from their clips first.` });
		db().delete(actionsTable).where(eq(actionsTable.id, id)).run();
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
