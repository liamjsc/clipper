import type { ServerInit } from '@sveltejs/kit';
import { startJobs } from '$lib/server/jobs';

export const init: ServerInit = () => {
	startJobs();
};
