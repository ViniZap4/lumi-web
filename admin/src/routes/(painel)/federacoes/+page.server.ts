import { isUUID } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import { act, field, invalid, privileged, read } from '#lib/server/api.ts';
import { cursorOf } from '#lib/server/guard.ts';
import { confirmed } from '#lib/rules.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const raw = event.url.searchParams.get('cofre')?.toLowerCase() ?? '';
	const vault = isUUID(raw) ? raw : undefined;
	const modo = event.url.searchParams.get('modo');
	const mode = modo === 'espelho' ? 'mirror' : modo === 'replica' ? 'replica' : undefined;
	const page = await read(event, (api) => api.federations({ vault, mode, after: cursorOf(event.url), limit: 50 }));
	return { ...page, vault: vault ?? null, mode: mode ?? null };
};

export const actions: Actions = {
	/** The local vault stays; the link row is kept with status "revoked". The vault slug is the typed confirmation. */
	revoke: async (event) => {
		const t = event.locals.t.federations.dialog;
		const data = await event.request.formData();
		const id = field(data, 'federation').toLowerCase();
		if (!isUUID(id)) return invalid(t.invalid);
		const fed = await read(event, async (api) => {
			const vault = field(data, 'vault').toLowerCase();
			if (!isUUID(vault)) return undefined;
			const page = await api.federations({ vault, limit: 200 });
			return page.items.find((f) => f.id === id);
		});
		if (!fed) return invalid(t.notFound);
		if (!confirmed(field(data, 'confirm'), fed.vault.slug)) {
			return invalid(t.typeError);
		}
		return privileged(event, data, fmt(t.message, { slug: fed.vault.slug, peer: fed.peerUrl }), (api) =>
			api.revokeFederation(id)
		);
	},

	/** Reversible: the follower stops dialling and home drops the open session. */
	pause: async (event) => {
		const t = event.locals.t.federations;
		const id = field(await event.request.formData(), 'federation').toLowerCase();
		if (!isUUID(id)) return invalid(t.dialog.invalid);
		return act(event, t.pauseDialog.message, (api) => api.pauseFederation(id), { conflict: t.notActive });
	},

	resume: async (event) => {
		const t = event.locals.t.federations;
		const id = field(await event.request.formData(), 'federation').toLowerCase();
		if (!isUUID(id)) return invalid(t.dialog.invalid);
		return act(event, t.resumeMessage, (api) => api.resumeFederation(id), { conflict: t.notActive });
	},

	/** Mirror side only: forgets the progress and runs a full pass again. */
	resync: async (event) => {
		const t = event.locals.t.federations;
		const id = field(await event.request.formData(), 'federation').toLowerCase();
		if (!isUUID(id)) return invalid(t.dialog.invalid);
		return act(event, t.resyncDialog.message, (api) => api.resyncFederation(id), { conflict: t.resyncDialog.conflict });
	}
};
