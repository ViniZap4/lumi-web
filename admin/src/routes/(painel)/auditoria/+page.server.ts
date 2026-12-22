import { redirect } from '@sveltejs/kit';
import { filterQuery, filtersOf } from '#lib/audit.ts';
import { read } from '#lib/server/api.ts';
import { nameRows, resolveFilters, scanAccess, suggest } from '#lib/server/audit.ts';
import { searchOf } from '#lib/server/guard.ts';
import type { PageServerLoad } from './$types';

const ROWS = 50;
const NOTHING = { entries: [], more: false, next: null };

export const load: PageServerLoad = async (event) => {
	const f = filtersOf(event.url);
	const search = searchOf(event.url) ?? '';
	const result = await read(event, async (api) => {
		const suggestions = search ? await suggest(api, search, event.locals.t) : [];
		if (suggestions.length === 1) return suggestions[0];
		const r = await resolveFilters(api, f);
		const query = { ...r.query, before: f.before };
		const page = r.unknown.length > 0 ? NOTHING : f.scope === 'access' ? await scanAccess(api, query, ROWS) : await api.audit({ ...query, limit: ROWS });
		return { ...r, page, suggestions, named: await nameRows(api, page.entries) };
	});
	if ('param' in result) {
		const q = new URLSearchParams(filterQuery(f));
		q.set(result.param, result.value);
		if (result.param === 'acao') q.delete('escopo');
		redirect(303, `/auditoria?${q}`);
	}
	return {
		entries: result.named.rows,
		names: result.named.names,
		more: result.page.more,
		next: result.page.next,
		filters: { scope: f.scope, user: f.user, vault: f.vault, action: f.action, from: f.from, to: f.to },
		query: filterQuery(f),
		search,
		suggestions: result.suggestions,
		userLabel: result.userLabel,
		vaultLabel: result.vaultLabel,
		unknown: result.unknown,
		invalid: f.invalid
	};
};
