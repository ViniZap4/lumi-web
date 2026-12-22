<script lang="ts">
	import { type AuditNames, type AuditRow, sentenceOf } from '../audit.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import AuditDisc from './AuditDisc.svelte';
	import Sentence from './Sentence.svelte';

	// What happened lately, beside a person or a book: read only, so it is a list and not rows for the cursor.
	type Props = { rows: readonly AuditRow[]; names: AuditNames; empty?: string };
	let { rows, names, empty }: Props = $props();
	const i = i18n();
	const f = $derived(i.f);
</script>

{#if rows.length === 0}
	<p class="muted none">{empty ?? i.t.common.empty.none}</p>
{:else}
	<ol class="feed">
		{#each rows as e (e.id)}
			<li>
				<AuditDisc row={e} {names} />
				<p><Sentence words={sentenceOf(e, names, i.t)} /></p>
				<time datetime={e.createdAt} title={f.formatDateTime(e.createdAt)}>{f.formatLogWhen(e.createdAt)}</time>
			</li>
		{/each}
	</ol>
{/if}

<style>
	.none {
		margin: 0;
		padding-inline: var(--inset);
	}
	.feed {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 11px;
		min-height: 38px;
		padding: 5px var(--inset);
	}
	p {
		flex: 1;
		min-width: 0;
		margin: 0;
	}
	time {
		flex: none;
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
</style>
