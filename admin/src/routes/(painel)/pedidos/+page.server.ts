import { type RequestState, REQUEST_STATES } from '#lib/access-requests.ts';
import { AdminError, isUUID } from '#lib/admin.ts';
import { items } from '#lib/enterprise.ts';
import { decodeProvider } from '#lib/providers.ts';
import { approve, block, forget, link, unblock } from '#lib/server/access-requests.ts';
import { read, readOptional } from '#lib/server/api.ts';
import { cursorOf, searchOf } from '#lib/server/guard.ts';
import type { Actions, PageServerLoad } from './$types';

/** `?situacao=` in the panel's language → the state of the API. */
const STATES: Readonly<Record<string, RequestState>> = { confirmacao: 'linking', bloqueados: 'blocked' };

export const load: PageServerLoad = async (event) => {
	const state = STATES[event.url.searchParams.get('situacao') ?? ''] ?? REQUEST_STATES[0];
	const raw = event.url.searchParams.get('provedor')?.toLowerCase() ?? '';
	const provider = isUUID(raw) ? raw : undefined;
	const q = searchOf(event.url);
	// The side lists do without: the requests are the page.
	const [page, providers, groups] = await Promise.all([
		read(event, async (api) => {
			try {
				return await api.accessRequests({ state, provider, q, cursor: cursorOf(event.url), limit: 50 });
			} catch (e) {
				if (e instanceof AdminError && e.kind === 'notFound') return null;
				throw e;
			}
		}),
		readOptional(event, (api) => api.optional('/providers', (r) => items(r, decodeProvider).map((p) => ({ id: p.id, name: p.name || p.slug })))),
		readOptional(event, async (api) => (await api.org()) && (await api.groups()).map((g) => ({ id: g.id, name: g.name })))
	]);
	return { page, state, provider: provider ?? null, q: q ?? '', providers: providers ?? [], groups: groups ?? [] };
};

export const actions: Actions = { approve, link, block, unblock, forget };
