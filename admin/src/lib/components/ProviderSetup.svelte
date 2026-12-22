<script lang="ts">
	// Step 2 of the setup, and the connection of a provider that is already on: the callback URL to paste at the
	// provider, the connection test and, while it is off, the button that turns it on.
	import { enhance } from '$app/forms';
	import Icon from './Icon.svelte';
	import Panel from './Panel.svelte';
	import { withToast } from '../enhance.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { type ProviderCheck, type ProviderDetail, type ProviderTest, onlyLinked, pendingChecks } from '#lib/providers.ts';
	import { toast } from '../toast.svelte.ts';

	type Props = { provider: ProviderDetail; canTest: boolean; onenable: () => void };
	let { provider: p, canTest, onenable }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.providers.setup);
	const uid = $props.id();
	let testing = $state(false);
	let result = $state<ProviderTest | null>(null);
	let failure = $state('');

	const checkName = (id: string) =>
		Object.hasOwn(t.checks, id) && id !== 'unknown' ? t.checks[id as 'discovery' | 'issuer' | 'jwks'] : fmt(t.checks.unknown, { id });
	const why = (c: ProviderCheck) => (c.code && Object.hasOwn(t.codes, c.code) ? t.codes[c.code as keyof typeof t.codes] : t.codes.unknown);

	const submit = withToast({
		pending: (on) => (testing = on),
		quiet: true,
		reset: false,
		success: (data) => {
			failure = '';
			result = (data?.test as ProviderTest | undefined) ?? null;
		},
		failure: (message) => {
			result = null;
			failure = message;
		}
	});

	async function copy() {
		try {
			await navigator.clipboard.writeText(p.callbackUrl);
			toast(t.callbackCopied, 'ok');
		} catch {
			toast(i.t.common.action.copyFailed, 'warn');
		}
	}
</script>

<Panel id="{uid}-t" title={p.enabled ? t.titleOn : t.title}>
	<div class="panel-in">
		<p class="label" id="{uid}-cb">{t.callback}</p>
		<div class="callback">
			<code aria-labelledby="{uid}-cb">{p.callbackUrl}</code>
			<button class="btn small" type="button" onclick={copy}><Icon name="copy" size={15} /> {i.t.common.action.copy}</button>
		</div>
		<p class="hint">{t.where[p.preset]}</p>

		<div class="row">
			{#if canTest}
				<form method="POST" action="?/test" use:enhance={(input) => (testing ? input.cancel() : submit(input))}>
					<button class="btn" type="submit" aria-disabled={testing} aria-busy={testing}>{testing ? t.testing : t.test}</button>
				</form>
			{/if}
			{#if !p.enabled}
				<button class="btn primary" type="button" data-key="e" data-opens-confirm onclick={onenable}>{i.t.providers.enable}</button>
				<span class="hint">{t.enableHint}</span>
			{/if}
		</div>
		{#if canTest}
			<div role="status">
				{#if failure}
					<p class="bad">{failure}</p>
				{:else if result}
					<p class={result.ok ? 'good' : 'bad'}><strong>{result.ok ? t.testOk : t.testBad}</strong></p>
					<ul>
						{#each result.checks as c (c.id)}
							<li>
								<span class={c.ok ? 'good' : 'bad'}><Icon name={c.ok ? 'check' : 'x'} size={15} /></span>
								<span>{checkName(c.id)}: {c.ok ? t.pass : t.fail}{#if !c.ok}<span class="why">{why(c)}</span>{/if}</span>
							</li>
						{/each}
						{#each pendingChecks(p.kind, result) as id (id)}
							<li class="skipped"><span aria-hidden="true">–</span><span>{checkName(id)}: {t.skipped}</span></li>
						{/each}
					</ul>
				{/if}
			</div>
			<p class="hint">{t.testHint}</p>
		{/if}
		{#if onlyLinked(p)}<div class="banner warn"><Icon name="alert" /><p>{t.nobody}</p></div>{/if}
	</div>
</Panel>

<style>
	.label {
		margin: 0 0 0.3rem;
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--ink-2);
	}
	.callback {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-bottom: 0.4rem;
	}
	.callback code {
		flex: 1 1 16rem;
		min-width: 0;
		padding: 0.4rem 0.6rem;
		border: 1px solid var(--hairline);
		border-radius: var(--radius-sm);
		overflow-wrap: anywhere;
		user-select: all;
	}
	.row {
		margin: 0.9rem 0 0.5rem;
	}
	ul {
		margin: 0 0 0.75rem;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		gap: 0.5rem;
		padding: 0.15rem 0;
	}
	[role='status'] p {
		margin: 0.5rem 0 0.25rem;
	}
	.skipped {
		color: var(--ink-3);
	}
	.skipped > :first-child {
		width: 15px;
		text-align: center;
	}
	.why {
		display: block;
		color: var(--ink-3);
	}
	.good {
		color: var(--color-success);
	}
	.bad {
		color: var(--color-error);
	}
</style>
