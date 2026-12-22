import { read } from '#lib/server/api.ts';
import type { LayoutServerLoad } from './$types';

/** The tree stays beside the group it opened: nothing of the address is read here, so moving between groups keeps it. */
export const load: LayoutServerLoad = async (event) => {
	const org = await read(event, (api) => api.org());
	const tree = org ? await read(event, (api) => api.groupTree()) : [];
	return { groups: { hasOrg: org !== null, tree } };
};
