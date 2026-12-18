<script lang="ts">
	// Per-link health of the federation (SPEC-ENTERPRISE §14.6): frames in/out, last frame, denials by cause. Counters
	// live since the server process started; ids and peer URLs only, never note content or paths.
	import { deniedTotal, type LinkHealth } from '../trust.ts';
	import { i18n } from '../i18n/use.ts';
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

<section class="block" aria-labelledby="trust-health-title">
	<h2 id="trust-health-title">{t.title}</h2>
	<p class="muted hint">{t.hint}</p>
	<div class="table-card">
		{#if rows === null}
			<p class="muted pad">{t.unavailable}</p>
		{:else if rows.length === 0}
			<p class="muted pad">{t.empty}</p>
		{:else}
			<div class="table-scroll">
				<table class="table">
					<thead>
						<tr>
							<th scope="col">{t.book}</th>
							<th scope="col">{t.peer}</th>
							<th scope="col">{t.connection}</th>
							<th scope="col" class="num">{t.frames}</th>
							<th scope="col">{t.last}</th>
							<th scope="col">{t.denied}</th>
						</tr>
					</thead>
					<tbody>
						{#each rows as r (`${r.vaultId}|${r.peerUrl}`)}
							<tr data-copy={r.vaultId}>
								<td class="primary"><a class="row-link" href="/cofres/{r.vaultId}">{books[r.vaultId] ?? r.vaultId.slice(0, 8)}</a></td>
								<td data-label={t.peer} class="mono">{r.peerUrl}</td>
								<td data-label={t.connection}><StatePill state={r.connected ? 'active' : 'neutral'} label={r.connected ? t.connected : t.offline} /></td>
								<td data-label={t.frames} class="num">{f.formatInt(r.framesIn)} / {f.formatInt(r.framesOut)}</td>
								<td data-label={t.last} class="muted" title={r.lastFrameAt ? f.formatDateTime(r.lastFrameAt) : ''}>{r.lastFrameAt ? f.formatRelative(r.lastFrameAt) : '—'}</td>
								<td data-label={t.denied} class:warn={deniedTotal(r) > 0}>
									{#if deniedTotal(r) === 0}
										<span class="muted">{t.none}</span>
									{:else}
										{#each Object.entries(r.denied).filter(([, n]) => n > 0) as [cause, n] (cause)}
											<span class="cause">{causes[cause] ?? cause} {f.formatInt(n)}</span>
										{/each}
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</section>

<style>
	.hint {
		margin: -0.4rem 0 0.6rem;
		font-size: 0.85rem;
	}
	.pad {
		padding: 1rem;
		margin: 0;
	}
	.cause + .cause::before {
		content: ' · ';
		color: var(--color-text-dim);
	}
	.warn {
		color: var(--color-warning);
	}
</style>
