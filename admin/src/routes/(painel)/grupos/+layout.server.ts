import { read, readOptional } from '#lib/server/api.ts';
import type { LayoutServerLoad } from './$types';

/** The tree stays beside the group it opened: only the route is read here, not which group, so moving between them keeps it. */
export const load: LayoutServerLoad = async (event) => {
	const alone = event.route.id === '/(painel)/grupos';
	// Beside an open group a tree that fails says so in its own pane.
	const got = await (alone ? read : readOptional)(event, async (api) => {
		const org = await api.org();
		return { hasOrg: org !== null, tree: org ? await api.groupTree() : [] };
	});
	return { groups: { hasOrg: got?.hasOrg ?? false, tree: got?.tree ?? [], failed: got === null } };
};
