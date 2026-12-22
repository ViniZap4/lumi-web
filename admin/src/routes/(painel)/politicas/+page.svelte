<script lang="ts">
	import { tick } from 'svelte';
	import Effects, { type Effect } from '#lib/components/Effects.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import StepUpForm from '#lib/components/StepUpForm.svelte';
	import { POLICY_VALUES, type PolicyKey, shortDuration } from '#lib/enterprise.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	// One column; a policy opens in its own row: its values, what the chosen one does, and the button.
	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.policies);
	const f = $derived(i.f);
	const p = $derived(data.policies);
	let editing = $state<PolicyKey | null>(null);
	let value = $state('');
	let form = $state<HTMLElement>();
	const openers: Partial<Record<PolicyKey, HTMLButtonElement>> = $state({});

	const current = (key: PolicyKey) => (key === 'registration' ? p?.registration?.value : p?.passwordLogin) ?? '';
	const name = (key: PolicyKey) => (key === 'registration' ? t.keys.registration : t.keys.passwordLogin);
	const label = (key: PolicyKey, v: string) => (t.values[key] as Record<string, string>)[v] ?? v;
	const about = (key: PolicyKey, v: string) => (t.about[key] as Record<string, string>)[v] ?? '';
	/** Opening sign-up exposes the server, so the page says so and the server asks for the password; closing is plain and quick. */
	const opening = $derived(editing === 'registration' && value === 'open' && current('registration') !== 'open');
	const changed = $derived(editing !== null && value !== current(editing));

	const effects = $derived.by((): Effect[] => {
		if (!editing || !changed) return [];
		if (opening) return [{ warn: t.effects.opening.exposed }, t.effects.opening.internet, t.effects.opening.password];
		if (editing === 'registration') return Object.values(t.effects.closing);
		if (value === 'enabled') return Object.values(t.effects.passwordOn);
		if (value === 'admin_only') return [{ warn: t.effects.adminOnly }, t.effects.passwordOff.sso, t.effects.passwordOff.password];
		return [{ warn: t.effects.passwordOff.who }, t.effects.passwordOff.sso, t.effects.passwordOff.password];
	});

	async function toggle(key: PolicyKey) {
		if (editing === key) return close();
		editing = key;
		value = current(key);
		await tick();
		choice()?.focus();
	}
	/** The keys go back to the row it was opened from. */
	function close() {
		const from = editing && openers[editing];
		editing = null;
		from?.focus();
	}
	const choice = () => form?.querySelector<HTMLInputElement>('input[name="value"]:checked');

	/** The arrows are the browser's. `j` and `k` do the same; Enter goes on to the button, it never sends from a choice. */
	function onkeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
		// The question in front of the form has its own keys.
		if ((e.target as Element).closest('dialog')) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			return close();
		}
		const at = e.target;
		if (!(at instanceof HTMLInputElement) || at.type !== 'radio') return;
		if (e.key === 'Enter') {
			e.preventDefault();
			if (changed) form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus();
			else close();
		} else if (e.key === 'j' || e.key === 'k') {
			e.preventDefault();
			const all = Array.from(form?.querySelectorAll<HTMLInputElement>('input[name="value"]') ?? []);
			const to = all[all.indexOf(at) + (e.key === 'j' ? 1 : -1)];
			to?.focus();
			to?.click();
		}
	}
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle} />

{#snippet policy(key: PolicyKey, help: string, from: string, warn = false)}
	{@const isOpen = editing === key}
	<Row opens data-kind="policy">
		<button bind:this={openers[key]} class="row-open" type="button" data-open data-key="e" data-opens-confirm data-legend={isOpen ? t.close : t.change} aria-expanded={isOpen} aria-controls={isOpen ? `pol-${key}` : undefined} onclick={() => toggle(key)}>{name(key)}</button>
		{#snippet value()}<span class:warn>{label(key, current(key))}</span>{/snippet}
		{#snippet why()}{from}{/snippet}
	</Row>
	{#if isOpen}
		<tr data-part>
			<td colspan="4">
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div class="in" id="pol-{key}" bind:this={form} {onkeydown}>
					<StepUpForm action="?/set" label={fmt(t.editTitle, { policy: name(key) })} submitLabel={opening ? t.openSignup : t.save}
						ready={changed} danger={key === 'password_login' || opening}
						confirm={key === 'password_login' || opening ? { action: opening ? t.openSignup : t.save, subject: `${name(key)}: ${label(key, value)}` } : null}
						onsuccess={() => { if (editing === key) close(); }}>
						<input type="hidden" name="key" value={key} />
						<p class="help">{help}</p>
						<fieldset>
							<legend class="sr-only">{name(key)}</legend>
							{#each POLICY_VALUES[key] as v (v)}
								<label class="option">
									<input type="radio" name="value" value={v} bind:group={value} />
									<span class="words"><span class="option-name">{label(key, v)}</span>{#if v === current(key)}{' '}<span class="now">{t.now}</span>{/if}<span class="what">{about(key, v)}</span></span>
								</label>
							{/each}
						</fieldset>
						<Effects items={effects} live />
					</StepUpForm>
				</div>
			</td>
		</tr>
	{/if}
{/snippet}

{#snippet fixed(name: string, shown: string, help: string)}
	<Row>{name}{#snippet value()}{shown}{/snippet}{#snippet why()}{help}{/snippet}</Row>
{/snippet}

{#if !p}
	<EmptyState title={t.unavailable.title} description={t.unavailable.desc} />
{:else}
	<Panel id="pol-server" title={t.server}>
		<Rows end="arrow">
			{#if p.registration}
				{@const isOpen = p.registration.value === 'open'}
				{@render policy('registration', t.help.registration, `${isOpen ? `${t.help.registrationIsOpen} ` : ''}${t.source[p.registration.source]}.`, isOpen)}
			{/if}
			{@render policy('password_login', t.help.passwordLogin, '')}
			{@render fixed(t.keys.ssoTtl, shortDuration(p.ssoSessionTtl), t.help.ssoTtl)}
		</Rows>
	</Panel>
{/if}
{#if data.org}
	<Panel id="pol-org" title={data.org.name} link={{ href: '/organizacao', label: t.inOrg }}>
		<Rows end="arrow">
			{@render fixed(t.keys.defaultRole, i.t.org.roles[data.org.defaultRole], t.help.defaultRole)}
			{@render fixed(t.keys.retention, f.plural(i.t.org.days, data.org.auditRetentionDays), t.help.retention)}
		</Rows>
	</Panel>
{/if}

<style>
	.warn {
		color: var(--color-warning);
	}
	.help {
		max-width: 64ch;
		margin: 2px 0 8px;
		color: var(--ink-3);
	}
	fieldset {
		margin: 0 -10px 12px;
		padding: 0;
		border: 0;
	}
	.option {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 9px 10px;
		border-radius: var(--radius);
		cursor: pointer;
	}
	.option:hover {
		background: var(--tint-hover);
	}
	.option:has(input:checked) {
		background: var(--accent-soft);
	}
	.option:has(input:focus-visible) {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.option input {
		flex: none;
		width: 16px;
		height: 16px;
		min-height: 0;
		margin: 2px 0 0;
		accent-color: var(--accent);
	}
	.option input:focus-visible {
		outline: none;
		box-shadow: none;
	}
	.option-name {
		font-weight: 550;
	}
	.now {
		margin-left: 4px;
		color: var(--ink-3);
	}
	.what {
		display: block;
		color: var(--ink-3);
	}
	/* Over the tint of the chosen one the quietest ink is too quiet. */
	.option:has(input:checked) :is(.now, .what) {
		color: var(--ink-2);
	}
	/* The button and the password stand on the line of the text above them. */
	.in :global(.field) {
		max-width: 340px;
	}
	@media (forced-colors: active) {
		.option:has(input:focus-visible) {
			outline: 2px solid;
		}
	}
</style>
