import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/** Games became sessions. Old links and bookmarks land on the same page. */
export const GET: RequestHandler = ({ params, url }) => {
	redirect(308, `/sessions/${params.rest}${url.search}`);
};
