import type { ServerInit } from '@sveltejs/kit';
import { pump } from '$lib/server/jobs';
import { dropRetiredSettings } from '$lib/server/settings';

export const init: ServerInit = () => {
	dropRetiredSettings();
	pump();
};
