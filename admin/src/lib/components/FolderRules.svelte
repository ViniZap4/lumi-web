<script lang="ts">
	// Restricted folders of a book, read-only (SPEC-ENTERPRISE §8.9): prefix, subjects with their level, note count.
	// Never a note path below a prefix: the admin API does not send one. Creating and removing rules is not here.
	import { subjectName, type FolderState, type SubjectNames } from '../folders.ts';
	import { i18n } from '../i18n/use.ts';
	import EmptyState from './EmptyState.svelte';
	import Icon from './Icon.svelte';

	type Props = {
		folders: FolderState;
		users: ReadonlyMap<string, string>;
		groups: ReadonlyMap<string, string>;
	};
	let { folders, users, groups }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.vaults.detail.folders);
	const f = $derived(i.f);
	const names: SubjectNames = $derived({ users, groups, org: t.org });
</script>

<section class="block" aria-labelledby="book-folders-title">
	<h2 id="book-folders-title">{t.title}</h2>
	<p class="muted hint">{t.hint}</p>
	<div class="table-card">
		{#if folders.state === 'personal'}
			<p class="muted pad"><Icon name="lock" size={14} /> {t.personal}</p>
		{:else if folders.state === 'unavailable'}
			<p class="muted pad">{t.unavailable}</p>
		{:else if folders.state === 'error'}
			<p class="pad err" role="alert"><Icon name="alert" size={14} /> {t.error}</p>
		{:else if folders.rules.length === 0}
			<EmptyState icon="lock" title={t.emptyTitle} description={t.emptyDesc} />
		{:else}
			<table class="table">
				<thead><tr><th scope="col">{t.prefix}</th><th scope="col">{t.subjects}</th><th scope="col" class="num">{t.notes}</th></tr></thead>
				<tbody>
					{#each folders.rules as r (r.id)}
						<tr>
							<td class="primary"><span class="mono prefix"><Icon name="lock" size={14} /> {r.prefix}</span></td>
							<td data-label={t.subjects}>
								{#if r.acl.length === 0}
									<span class="muted">{t.ownerOnly}</span>
								{:else}
									<ul class="subjects">
										{#each r.acl as a, n (n)}
											<li>
												<span class="kind">{t.kinds[a.subjectKind]}</span>
												{#if a.subjectKind === 'group' && a.subjectId}
													<a href="/grupos/{a.subjectId}">{subjectName(a, names)}</a>
												{:else if a.subjectKind === 'user' && a.subjectId}
													<a href="/usuarios/{a.subjectId}">{subjectName(a, names)}</a>
												{:else}
													<span>{subjectName(a, names)}</span>
												{/if}
												<span class="level" class:write={a.level === 'write'}>{t.levels[a.level]}</span>
											</li>
										{/each}
									</ul>
								{/if}
							</td>
							<td data-label={t.notes} class="num" title={f.plural(t.noteCount, r.notes)}>{f.formatInt(r.notes)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</section>

<style>
	.hint {
		margin: -0.4rem 0 0.6rem;
		font-size: 0.85rem;
	}
	.pad {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 1rem;
		margin: 0;
	}
	.err {
		color: var(--color-error);
	}
	.prefix {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		overflow-wrap: anywhere;
	}
	.subjects {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.subjects li {
		display: inline-flex;
		align-items: baseline;
		gap: 0.3rem;
		padding: 0.1rem 0.55rem;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		background: var(--color-surface);
		font-size: 0.85rem;
	}
	.kind {
		color: var(--color-text-dim);
		font-size: 0.75rem;
	}
	.level {
		color: var(--color-text-dim);
		font-size: 0.75rem;
	}
	.level.write {
		color: var(--color-secondary);
	}
</style>
