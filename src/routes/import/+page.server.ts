import { footageView } from '$lib/server/footage';
import { checkTools } from '$lib/server/library';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => footageView(checkTools());
