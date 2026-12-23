// Public entry of the panel's i18n layer. pt-BR is the source catalog and always bundled; English is one lazy chunk (./en.ts).
// Each `catalog/<ns>.ts` exports `messages`; each `catalog/<ns>.en.ts` is typed `satisfies Catalog<typeof messages>`.
import { messages as audit } from './catalog/audit.ts';
import { messages as auditLabels } from './catalog/auditLabels.ts';
import { messages as auditSay } from './catalog/auditSay.ts';
import { messages as common } from './catalog/common.ts';
import { messages as components } from './catalog/components.ts';
import { messages as errors } from './catalog/errors.ts';
import { messages as federations } from './catalog/federations.ts';
import { messages as invites } from './catalog/invites.ts';
import { messages as keys } from './catalog/keys.ts';
import { messages as login } from './catalog/login.ts';
import { messages as nav } from './catalog/nav.ts';
import { messages as overview } from './catalog/overview.ts';
import { messages as sessions } from './catalog/sessions.ts';
import { messages as tokens } from './catalog/tokens.ts';
import { messages as users } from './catalog/users.ts';
import { messages as vaults } from './catalog/vaults.ts';
import { messages as org } from './catalog/org.ts';
import { messages as groups } from './catalog/groups.ts';
import { messages as access } from './catalog/access.ts';
import { messages as providers } from './catalog/providers.ts';
import { messages as policies } from './catalog/policies.ts';
import { messages as trust } from './catalog/trust.ts';
import { messages as webhooks } from './catalog/webhooks.ts';
import { messages as members } from './catalog/members.ts';
import { messages as requests } from './catalog/requests.ts';
import type { Locale } from './locale.ts';

/** Every catalog namespace, in pt-BR. */
export const pt = {
	audit,
	auditLabels,
	auditSay,
	common,
	components,
	errors,
	federations,
	invites,
	keys,
	login,
	members,
	nav,
	overview,
	sessions,
	tokens,
	users,
	vaults,
	org,
	groups,
	access,
	providers,
	policies,
	trust,
	webhooks,
	requests,
};

export type Bundle = typeof pt;

let en: Promise<Bundle> | null = null;

/** The catalogs for a locale. English loads on demand (it falls back to pt-BR if the chunk cannot load). */
export async function loadBundle(locale: Locale): Promise<Bundle> {
	if (locale !== 'en') return pt;
	try {
		return await (en ??= import('./en.ts').then((m) => m.default as unknown as Bundle));
	} catch {
		en = null;
		return pt;
	}
}

export { resolveLocale, langPrefOf, LANGUAGE_PREFS, LOCALES, DEFAULT_LOCALE, LANG_COOKIE, type Locale, type LanguagePref } from './locale.ts';
export { fmt, plural, type Params, type Plural } from './format.ts';
export type { Catalog } from './types.ts';
