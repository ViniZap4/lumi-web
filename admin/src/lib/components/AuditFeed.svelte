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
				<time datetime={e.createdAt} title={f.formatDateTime(e.createdAt)}>{f.formatLogWhen(e.createdAt)}</time>
				<AuditDisc row={e} {names} />
				<p><Sentence words={sentenceOf(e, names, i.t)} /></p>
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
		gap: 12px;
		min-height: 40px;
		margin-inline: var(--inset);
		padding: 4px 0;
	}
	p {
		flex: 1;
		min-width: 0;
		margin: 0;
	}
	time {
		flex: none;
		min-width: 104px;
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	@media (max-width: 719px) {
		li {
			display: grid;
			grid-template-columns: 24px minmax(0, 1fr);
			gap: 0 12px;
		}
		p {
			grid-area: 1 / 2;
		}
		time {
			grid-area: 2 / 2;
			font-size: 12px;
		}
	}
</style>
