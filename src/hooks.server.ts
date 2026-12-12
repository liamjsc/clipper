import type { ServerInit } from '@sveltejs/kit';
import { db } from '$lib/server/db/index';

export const init: ServerInit = () => {
	void db;
};
