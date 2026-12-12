import type { ServerInit } from '@sveltejs/kit';
import { pump } from '$lib/server/jobs';

export const init: ServerInit = () => {
	pump();
};
