<script lang="ts">
	// Who gets in by one provider: a rule per domain, what happens to the others, and whether requests are kept. Each line
	// opens in place and is saved by itself. The first lines say, in words, what happens as it is now.
	import { tick } from 'svelte';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import GroupChecks from './GroupChecks.svelte';
	import Options from './Options.svelte';
	import Panel from './Panel.svelte';
	import Row from './Row.svelte';
	import Rows from './Rows.svelte';
	import StepUpForm from './StepUpForm.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { type DomainRule, type DomainRules, type ProviderDetail, RULE_ACTIONS, asciiDomain, publicMail } from '#lib/providers.ts';

	type Props = { provider: ProviderDetail; rules: DomainRules; groups: readonly { id: string; name: string }[] | null };
	let { provider: p, rules, groups }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.providers.entry);
	const f = $derived(i.f);
	const uid = $props.id();
	const keeps = $derived(p.accessRequests !== false);
	const choices = $derived(RULE_ACTIONS.map((a) => ({ value: a, label: t.actions[a], about: t.about[a] })));

	/** `rule:<domain>`, `others` or `requests`. */
	let opened = $state<string | null>(null);
	let value = $state('');
	let form = $state<HTMLElement>();
	let from: HTMLElement | null = null;
	let target = $state<DomainRule | null>(null);
	let removeOpen = $state(false);
	let domain = $state('');
	let action = $state<string>('ask');
	let adding = $state(0);
	let invalidField = $state<string | null>(null);

	const names = (ids: readonly string[]) => {
		const known = ids.map((g) => groups?.find((x) => x.id === g)?.name).filter((n) => n !== undefined);
		return ids.length === 0 ? t.noGroups : known.length === ids.length ? known.join(', ') : f.plural(t.groupCount, ids.length);
	};
	const some = (list: readonly string[]) => (list.length > 4 ? fmt(t.more, { list: list.slice(0, 3).join(', '), n: f.formatInt(list.length - 3) }) : list.join(', '));
	const now = $derived.by((): string[] => {
		const n = t.now;
		if (rules.items.length > 0) {
			const of = (a: string) => rules.items.filter((r) => r.action === a).map((r) => r.domain);
			const said = RULE_ACTIONS.flatMap((a) => (of(a).length ? [fmt(a === 'ask' && !keeps ? n.askOff : n[a], { list: some(of(a)) })] : []));
			return [...said, rules.unmatched === 'block' ? n.othersBlock : keeps ? n.othersAsk : n.othersAskOff];
		}
		const rest = keeps ? n.restAsk : n.restOut;
		if (!p.jit) return [n.noJit, rest];
		return p.domains.length ? [fmt(n.jitDomains, { list: some(p.domains) }), rest] : [n.jitAll];
	});
	const isPublic = (d: string) => publicMail(d).length > 0;
	const typed = $derived(asciiDomain(domain));

	async function toggle(e: MouseEvent, id: string, start: string) {
		if (opened === id) return close();
		from = e.currentTarget as HTMLElement;
		opened = id;
		value = start;
		await tick();
		form?.querySelector<HTMLInputElement>('input:checked')?.focus();
	}
	/** The keys go back to the line it was opened from. */
	function close() {
		opened = null;
		from?.focus();
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || e.defaultPrevented || (e.target as Element).closest('dialog')) return;
		e.preventDefault();
		close();
	}
</script>

{#snippet opener(id: string, start: string, text: string)}
	{@const isOpen = opened === id}
	<button class="row-open" type="button" data-open data-key="e" data-opens-confirm data-legend={isOpen ? t.close : t.change} aria-expanded={isOpen}
		aria-controls={isOpen ? `${uid}-part` : undefined} onclick={(e) => toggle(e, id, start)}>{text}</button>
{/snippet}

{#snippet part(name: string, act: string, body: import('svelte').Snippet)}
	<tr data-part>
		<td colspan="4">
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="in" id="{uid}-part" bind:this={form} {onkeydown}>
				<StepUpForm action="?/{act}" label={name} submitLabel={t.save} onsuccess={close}>{@render body()}</StepUpForm>
			</div>
		</td>
	</tr>
{/snippet}

<Panel id="{uid}-t" title={t.title} count={rules.items.length || undefined}>
	<div class="panel-in now">
		<p>{t.nowLead}</p>
		<ul data-testid="entry-now">{#each now as line (line)}<li>{line}</li>{/each}</ul>
		<p>{t.signup}</p>
	</div>
	<Rows cols={[t.cols.domain, t.cols.result, t.cols.detail, t.cols.actions]} end="actions">
		{#each rules.items as r (r.domain)}
			{@const id = `rule:${r.domain}`}
			<Row opens label={r.domain} data-copy={r.domain} data-kind="entry" actions={[{ label: t.remove, key: 'd', danger: true, run: () => { target = r; removeOpen = true; } }]}>
				{@render opener(id, r.action, r.domain)}
				{#snippet value()}{t.actions[r.action]}{/snippet}
				{#snippet why()}{#if r.action === 'create'}{names(r.groups)}{#if isPublic(r.domain)}{' · '}<span class="warn">{t.openToAll}</span>{/if}{/if}{/snippet}
			</Row>
			{#if opened === id}
				{#snippet body()}
					<input type="hidden" name="was" value={r.domain} />
					<Options name="action" label={t.result} options={choices} bind:value />
					{#if value === 'create'}
						{#if isPublic(r.domain)}<p class="warn">{fmt(t.publicMail, { domain: r.domain })}</p>{/if}
						<GroupChecks groups={groups ?? []} chosen={r.groups} label={t.groups} hint={t.groupsHint} />
					{/if}
				{/snippet}
				{@render part(r.domain, 'rule', body)}
			{/if}
		{/each}
		{#if rules.items.length > 0}
			<Row opens data-kind="entry">
				{@render opener('others', rules.unmatched, t.others)}
				{#snippet value()}{t.actions[rules.unmatched]}{/snippet}
				{#snippet why()}{t.othersWhy}{/snippet}
			</Row>
			{#if opened === 'others'}
				{#snippet body()}<Options name="value" label={t.others} options={choices.filter((c) => c.value !== 'create')} bind:value />{/snippet}
				{@render part(t.others, 'others', body)}
			{/if}
		{/if}
		{#if p.accessRequests !== null}
			<Row opens data-kind="entry">
				{@render opener('requests', p.accessRequests ? 'on' : 'off', t.requests)}
				{#snippet value()}{p.accessRequests ? t.on : t.off}{/snippet}
				{#snippet why()}{t.requestsWhy}{/snippet}
			</Row>
			{#if opened === 'requests'}
				{#snippet body()}<Options name="value" label={t.requests} options={[{ value: 'on', label: t.on, about: t.onAbout }, { value: 'off', label: t.off, about: t.offAbout }]} bind:value />{/snippet}
				{@render part(t.requests, 'records', body)}
			{/if}
		{/if}
	</Rows>
	<div class="panel-in">
		<StepUpForm action="?/rule" quiet submitLabel={t.add} label={t.add} bind:invalidField onsuccess={() => { domain = ''; action = 'ask'; adding++; }}>
			<div class="pair">
				<div class="field">
					<label for="{uid}-d">{t.domain}</label>
					<input id="{uid}-d" name="domain" type="text" bind:value={domain} required maxlength="254" autocomplete="off" autocapitalize="off" spellcheck="false"
						aria-describedby="{uid}-dh {uid}-dw" aria-invalid={invalidField === 'domain' ? 'true' : undefined} />
					<span class="hint" id="{uid}-dh">{t.domainHint}{#if typed && typed !== domain.trim().toLowerCase().replace(/^@/, '')}{' '}{t.stored} <span class="mono ascii">{typed}</span>{/if}</span>
				</div>
				<div class="field">
					<label for="{uid}-a">{t.result}</label>
					<select id="{uid}-a" name="action" bind:value={action} aria-describedby="{uid}-ah">
						{#each choices as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
					</select>
					<span class="hint" id="{uid}-ah">{choices.find((c) => c.value === action)?.about}</span>
				</div>
			</div>
			<p class="warn" id="{uid}-dw" role="status">{#if action === 'create' && typed && isPublic(typed)}{fmt(t.publicMail, { domain: typed })}{/if}</p>
			{#if action === 'create'}{#key adding}<GroupChecks groups={groups ?? []} label={t.groups} hint={t.groupsHint} />{/key}{/if}
			{#if rules.items.length === 0 && p.jit}<p class="hint">{t.first}</p>{/if}
		</StepUpForm>
	</div>
</Panel>

{#if target}
	<ConfirmDialog bind:open={removeOpen} title={fmt(t.removeTitle, { domain: target.domain })} action="?/unrule" fields={{ domain: target.domain }} confirmLabel={t.remove} danger>
		<p>{rules.items.length > 1 ? fmt(t.removeBody, { domain: target.domain }) : t.removeLast}</p>
	</ConfirmDialog>
{/if}

<style>
	.now p {
		margin: 0;
		color: var(--ink-3);
	}
	.now ul {
		margin: 4px 0 8px;
		padding-left: 1.1rem;
		overflow-wrap: anywhere;
	}
	.ascii {
		display: inline-block;
		max-width: 100%;
		overflow-wrap: anywhere;
	}
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
		gap: 0 1rem;
	}
	.warn {
		color: var(--color-warning);
	}
	p.warn {
		margin: 0 0 10px;
	}
	p.warn:empty {
		display: none;
	}
</style>
