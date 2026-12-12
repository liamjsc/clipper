import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { clipTags, db } from '$lib/server/db/index';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ params }) => {
	const tag = db().select({ id: clipTags.id }).from(clipTags).where(eq(clipTags.id, Number(params.id))).get();
	if (!tag) error(404, 'No such tag');
	db().delete(clipTags).where(eq(clipTags.id, tag.id)).run();
	return new Response(null, { status: 204 });
};
