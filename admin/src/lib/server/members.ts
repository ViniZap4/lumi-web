import { fail } from '@sveltejs/kit';
import { type AdminError, type VaultMember, isUUID } from '../admin.ts';
import { fmt } from '../i18n/format.ts';
import { remainingVia } from '../members.ts';
import { type ActResult, type Context, field, invalid, privileged, readOptional } from './api.ts';

/** Refusals whose shared sentence talks about something else; the rest use the common mapping (errors catalog). */
function refusal(event: Context) {
	const m = event.locals.t.members.refusals;
	return (e: AdminError) => {
		const code = e.details.code;
		const say = (message: string) => fail(e.status ?? 502, { ok: false as const, message });
		if (e.status === 409 && code === 'book_kind') return say(m.book_kind);
		if (e.status === 409 && code === 'federated') return say(m.federated);
		// The contract's 404 always carries a code; a bare one is a server without the route.
		if (e.status === 404) return say(code === 'not_found' ? m.gone : m.unsupported);
		if (e.status === 405) return say(m.unsupported);
		return undefined;
	};
}

/** Adds a person to a book or changes their role (SPEC-ADMIN §2.11), from the book's page or the person's. */
export async function putMember(event: Context, data: FormData, vault: string, user: string): Promise<ActResult> {
	const t = event.locals.t.members;
	const role = field(data, 'role_id').toLowerCase();
	if (!isUUID(vault) || !isUUID(user) || !isUUID(role)) return invalid(t.invalid);
	const saved: { member?: VaultMember } = {};
	const result = await privileged(
		event,
		data,
		'',
		async (api) => {
			saved.member = await api.putVaultMember(vault, user, role);
		},
		{},
		refusal(event)
	);
	if (!('ok' in result) || !saved.member) return result;
	return { ok: true, message: fmt(t.saved, { name: saved.member.user.username, role: saved.member.role.name }) };
}

/** Removes a person's direct role and says so plainly when a group or the organization still lets them in (rule 12). */
export async function removeMember(event: Context, data: FormData, vault: string, user: string): Promise<ActResult> {
	const t = event.locals.t.members;
	if (!isUUID(vault) || !isUUID(user)) return invalid(t.invalid);
	const result = await privileged(event, data, '', (api) => api.deleteVaultMember(vault, user), {}, refusal(event));
	if (!('ok' in result)) return result;
	const seen = await readOptional(event, async (api) => {
		const [person, book] = await Promise.all([api.user(user), api.vault(vault)]);
		const books = await api.userBooks(user, { q: book.slug, limit: 200 });
		const left = books?.items.find((b) => b.vault.id === vault);
		return { name: person.username, book: book.slug, via: left ? remainingVia(left, t.org) : [] };
	});
	const message = seen === null ? t.removal.unknown : fmt(seen.via.length ? t.removal.doneStays : t.removal.done, { ...seen, via: seen.via.join(', ') });
	return { ok: true, message };
}

/** The account behind this panel session, or null for an lpa_ token (both member writes need a person). */
export function selfOf(event: Pick<Context, 'locals'>): string | null {
	const meta = event.locals.session?.meta;
	return meta?.kind === 'session' ? (meta.userId ?? null) : null;
}
