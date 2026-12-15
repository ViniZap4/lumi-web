import { error } from '@sveltejs/kit';
import { AdminError, adminErrorMessage } from '#lib/admin.ts';
import { matrixCsv } from '#lib/enterprise.ts';
import { shortId } from '#lib/format.ts';
import { addressOf, clientFor, signOut } from '#lib/server/api.ts';
import { loadLabels, matrixFilterOf, sortRows } from '#lib/server/access.ts';
import type { RequestHandler } from './$types';

/**
 * The access matrix for one person, group or book, as CSV (SPEC-ENTERPRISE §15.3). Levels and the reason chain only:
 * never content, titles or paths. Behind the panel session; cells guarded against formula injection.
 */
export const GET: RequestHandler = async (event) => {
	const session = event.locals.session;
	const t = event.locals.t;
	if (!session) error(401, t.audit.export.sessionEnded);
	const filter = matrixFilterOf(event.url);
	if (!filter) error(400, t.access.export.needFilter);
	const api = clientFor(session.token, addressOf(event));
	let body: string;
	try {
		const labels = await loadLabels(api);
		const rows = sortRows(await api.accessMatrix(filter), labels);
		const users = new Map(labels.users.map((u) => [u.id, u.username]));
		const vaults = new Map(labels.vaults.map((v) => [v.id, v.slug]));
		const c = t.access.cols;
		body = matrixCsv(
			rows,
			(id) => users.get(id) ?? shortId(id),
			(id) => vaults.get(id) ?? shortId(id),
			[c.user, c.userId, c.vault, c.vaultId, c.level, c.via, c.ceilings]
		);
	} catch (e) {
		if (!(e instanceof AdminError)) throw e;
		if (e.kind === 'unauthorized') signOut(event, session);
		error(e.kind === 'offline' ? 503 : e.kind === 'notFound' ? 404 : 502, adminErrorMessage(e, {}, t));
	}
	const stamp = new Date().toISOString().slice(0, 10);
	return new Response('﻿' + body, {
		headers: {
			'Content-Type': 'text/csv; charset=utf-8',
			'Content-Disposition': `attachment; filename="${t.access.export.filename}-${stamp}.csv"`,
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};
