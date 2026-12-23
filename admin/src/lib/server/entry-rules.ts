import { type AdminClient, AdminError, isUUID } from '../admin.ts';
import { type DomainRule, type DomainRules, MAX_RULES, MAX_RULE_GROUPS, RULE_ACTIONS, asciiDomain, decodeProvider, rulesBody } from '../providers.ts';
import { type Context, field, invalid, privileged } from './api.ts';
import { providerFailure } from './providers.ts';

type Event = Context & { request: Request; params: { id: string } };

/**
 * The API replaces the rules as a whole. Each change here is of one of them, so the rest is what the server has when it is
 * saved, never what the page showed when it was opened.
 */
async function change(event: Event, data: FormData, message: string, next: (now: DomainRules) => DomainRules) {
	const t = event.locals.t.providers;
	const id = event.params.id.toLowerCase();
	if (!isUUID(id)) return invalid(t.invalid);
	return privileged(
		event,
		data,
		message,
		async (api: AdminClient) => {
			const now = (await api.optional(`/providers/${id}`, decodeProvider))?.rules;
			if (!now) throw new AdminError('notFound', 404);
			await api.change('PATCH', `/providers/${id}`, { rules: rulesBody(next(now)) });
		},
		{},
		(error) => (error.details.code === 'rule_gone' ? invalid(t.entry.gone) : providerFailure(event)(error))
	);
}
const refuse = (code: string): never => {
	throw new AdminError('unprocessable', 422, { code });
};

/** Adds a rule, or changes the one of the domain in `was`. */
export async function rule(event: Event) {
	const t = event.locals.t.providers;
	const data = await event.request.formData();
	const was = field(data, 'was');
	const domain = was || asciiDomain(field(data, 'domain'));
	if (!domain) return invalid(t.errors.rule_domain_invalid, { field: 'domain' });
	const action = RULE_ACTIONS.find((a) => a === field(data, 'action'));
	if (!action) return invalid(t.errors.rule_action_invalid, { field: 'action' });
	const groups = action === 'create' ? [...new Set(data.getAll('group').map((g) => String(g).toLowerCase()))] : [];
	if (groups.length > MAX_RULE_GROUPS || !groups.every(isUUID)) return invalid(t.errors.unknown_group, { field: 'group' });
	const made: DomainRule = { domain, action, groups };
	return change(event, data, t.entry.savedMsg, (now) => {
		const has = now.items.some((r) => r.domain === domain);
		if (was) return has ? { ...now, items: now.items.map((r) => (r.domain === was ? made : r)) } : refuse('rule_gone');
		if (has) refuse('rule_domain_duplicate');
		if (now.items.length >= MAX_RULES) refuse('too_many_rules');
		return { ...now, items: [...now.items, made] };
	});
}

export async function unrule(event: Event) {
	const data = await event.request.formData();
	const domain = field(data, 'domain');
	return change(event, data, event.locals.t.providers.entry.removedMsg, (now) =>
		now.items.some((r) => r.domain === domain) ? { ...now, items: now.items.filter((r) => r.domain !== domain) } : refuse('rule_gone')
	);
}

export async function others(event: Event) {
	const data = await event.request.formData();
	const value = field(data, 'value');
	if (value !== 'ask' && value !== 'block') return invalid(event.locals.t.providers.errors.rule_action_invalid);
	return change(event, data, event.locals.t.providers.entry.changedMsg, (now) => ({ ...now, unmatched: value }));
}

export async function records(event: Event) {
	const t = event.locals.t.providers;
	const id = event.params.id.toLowerCase();
	const data = await event.request.formData();
	const value = field(data, 'value');
	if (!isUUID(id) || (value !== 'on' && value !== 'off')) return invalid(t.invalid);
	return privileged(event, data, t.entry.changedMsg, (api) => api.change('PATCH', `/providers/${id}`, { access_requests: value === 'on' }), {}, providerFailure(event));
}
