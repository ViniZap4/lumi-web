import { read } from '#lib/server/api.ts';
import { loadLabels, matrixFilterOf, sortRows } from '#lib/server/access.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const filter = matrixFilterOf(event.url);
	const org = await read(event, (api) => api.org());
	if (!org) return { hasOrg: false, filter: null, labels: { users: [], groups: [], vaults: [] }, rows: [] };
	const labels = await read(event, (api) => loadLabels(api));
	const rows = filter ? sortRows(await read(event, (api) => api.accessMatrix(filter)), labels) : [];
	return { hasOrg: true, filter, labels, rows };
};
