<script lang="ts">
	// Per-link health of the federation (SPEC-ENTERPRISE §14.6): frames in/out, last frame, denials by cause. Counters
	// live since the server process started; ids and peer URLs only, never note content or paths.
	import { deniedTotal, type LinkHealth } from '../trust.ts';
	import { i18n } from '../i18n/use.ts';
	import Icon from './Icon.svelte';
	import Panel from './Panel.svelte';
	import Row from './Row.svelte';
	import Rows from './Rows.svelte';
	import StatePill from './StatePill.svelte';

	type Props = {
		/** null: the server does not report health. */
		rows: LinkHealth[] | null;
		/** Book slugs by id, when the federations list named them. */
		books: Readonly<Record<string, string>>;
	};
	let { rows, books }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.trust.health);
	const f = $derived(i.f);
	const causes: Record<string, string> = $derived(t.causes);
</script>

<Panel id="trust-health-title" title={t.title} count={rows?.length || undefined}>
	<p>{t.hint}</p>
	{#if rows === null}
		<p>{t.unavailable}</p>
	{:else if rows.length === 0}
		<p>{t.empty}</p>
	{:else}
		<Rows cols={[t.book, t.connection, t.frames]} end="arrow">
			{#each rows as r (`${r.vaultId}|${r.peerUrl}`)}
				{@const name = books[r.vaultId] ?? r.vaultId.slice(0, 8)}
				{@const denied = deniedTotal(r) ? `${t.denied}: ${Object.entries(r.denied).filter(([, n]) => n > 0).map(([cause, n]) => `${causes[cause] ?? cause} ${f.formatInt(n)}`).join(', ')}` : ''}
				{@const last = `${t.last}: ${r.lastFrameAt ? f.formatRelative(r.lastFrameAt) : '—'}`}
				{@const about = [r.peerUrl, last, `${t.frames}: ${f.formatInt(r.framesIn)} / ${f.formatInt(r.framesOut)}`, denied || `${t.denied}: ${t.none}`].join(' · ')}
				<Row label={name} {about} opens data-copy={r.vaultId}>
					{#snippet icon()}<span class="glyph"><Icon name="book" /></span>{/snippet}
					<a class="row-link" href="/cofres/{r.vaultId}">{name}</a>
					{#snippet value()}<StatePill state={r.connected ? 'active' : 'neutral'} label={r.connected ? t.connected : t.offline} />{/snippet}
					{#snippet why()}<span class="one" class:warn={denied !== ''} title={about} aria-hidden="true">{denied || last}</span><span class="sr-only">{about}</span>{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
</Panel>

<style>
	.warn {
		color: var(--color-warning);
	}
</style>
