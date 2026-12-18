<script lang="ts">
	// Restricted folders of a book (SPEC-ENTERPRISE §8.9, §15.1): prefix, subjects with their level, note count, and the
	// rule writes (create, delete, add a manager), offered on group and org books only: a standard
	// book, a personal book and a one-way mirror are read-only states, not errors. Never a note path below a
	// prefix: the admin API does not send one. The panel never edits a rule's allow-list: the admin route only creates,
	// and the book's own managers change the list through the app. Every write goes through ConfirmDialog (step-up on 428, typed prefix on
	// delete); the server stays the authority (`rule_lockout`, `rule_exists`, `invalid_prefix`).
	import type { BookKind, FolderRule, LocalFolderSubject } from '../enterprise.ts';
	import { folderWrites, rowsOf, subjectName, type ACLRow, type FolderState, type SubjectNames } from '../folders.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import EmptyState from './EmptyState.svelte';
	import Icon from './Icon.svelte';

	type Props = {
		folders: FolderState;
		users: ReadonlyMap<string, string>;
		groups: ReadonlyMap<string, string>;
		/** The book; null hides every write (a read-only listing). `mirror`: a one-way mirror follower. */
		vault?: { slug: string; kind: BookKind | null; mirror?: boolean } | null;
	};
	let { folders, users, groups, vault = null }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.vaults.detail.folders);
	const f = $derived(i.f);
	const names: SubjectNames = $derived({ users, groups, org: t.org });
	/** Group and org books take admin writes; standard and mirror books say why they are read-only here. */
	const writes = $derived(vault === null ? null : folderWrites(vault.kind, vault.mirror === true));
	const writable = $derived(writes === 'ok' && folders.state === 'ok');
	const readOnlyNote = $derived(folders.state === 'ok' && (writes === 'standard' || writes === 'mirror') ? t.readOnly[writes] : null);
	/** Only a book of an organization has `org` and group subjects to offer. */
	const enterprise = $derived(vault?.kind != null);
	const kindChoices = $derived<LocalFolderSubject[]>(enterprise ? ['user', 'group', 'org'] : ['user']);
	const userList = $derived([...users].sort((a, b) => a[1].localeCompare(b[1])));
	const groupList = $derived([...groups].sort((a, b) => a[1].localeCompare(b[1])));

	let createOpen = $state(false);
	let prefix = $state('');
	let rows = $state<ACLRow[]>([]);
	let removing = $state<FolderRule | null>(null);
	let removeOpen = $state(false);
	let managing = $state<FolderRule | null>(null);
	let managerOpen = $state(false);
	let managerKind = $state<'user' | 'group'>('user');
	let managerId = $state('');

	const rowsReady = $derived.by(() => {
		if (rows.length === 0 || !rows.some((r) => r.level === 'write')) return false;
		const seen = new Set<string>();
		for (const r of rows) {
			if (r.kind !== 'org' && r.subject === '') return false;
			const key = r.kind === 'org' ? 'org' : `${r.kind}:${r.subject}`;
			if (seen.has(key)) return false;
			seen.add(key);
		}
		return true;
	});

	function openCreate() {
		prefix = '';
		rows = rowsOf(null);
		createOpen = true;
	}
	function addRow() {
		rows.push({ kind: 'user', subject: '', level: 'read' });
	}
	function setKind(row: ACLRow, kind: LocalFolderSubject) {
		row.kind = kind;
		row.subject = '';
	}
	function rowName(row: ACLRow): string {
		if (row.kind === 'org') return t.org;
		const map = row.kind === 'user' ? users : groups;
		return map.get(row.subject) ?? t.kinds[row.kind];
	}
</script>

<section class="block" aria-labelledby="book-folders-title">
	<div class="card-head">
		<h2 id="book-folders-title">{t.title}</h2>
		{#if writable}
			<button class="btn small primary" type="button" onclick={openCreate}><Icon name="plus" size={14} /> {t.add}</button>
		{/if}
	</div>
	<p class="muted hint">{t.hint}</p>
	{#if writable}<p class="muted hint">{t.managedInApp}</p>{/if}
	{#if readOnlyNote}<p class="muted hint read-only"><Icon name="lock" size={14} /> {readOnlyNote}</p>{/if}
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
				<thead>
					<tr>
						<th scope="col">{t.prefix}</th>
						<th scope="col">{t.subjects}</th>
						<th scope="col" class="num">{t.notes}</th>
						{#if writable}<th scope="col"><span class="sr-only">{t.actions}</span></th>{/if}
					</tr>
				</thead>
				<tbody>
					{#each folders.rules as r (r.id)}
						<tr data-copy={r.id}>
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
													<span class:mono={a.subjectRef !== null}>{subjectName(a, names)}</span>
												{/if}
												<span class="level" class:write={a.level === 'write'}>{t.levels[a.level]}</span>
											</li>
										{/each}
									</ul>
								{/if}
							</td>
							<td data-label={t.notes} class="num" title={f.plural(t.noteCount, r.notes)}>{f.formatInt(r.notes)}</td>
							{#if writable}
								<td class="actions">
									<button class="btn small" type="button"
										onclick={() => { managing = r; managerKind = 'user'; managerId = ''; managerOpen = true; }}>{t.addManager}</button>
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm
										onclick={() => { removing = r; removeOpen = true; }}>{t.delete}</button>
								</td>
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</section>

{#if writable && vault}
	<ConfirmDialog bind:open={createOpen} title={fmt(t.form.createTitle, { slug: vault.slug })}
		action="?/folderSave" confirmLabel={t.form.create}
		ready={prefix.trim() !== '' && rowsReady}>
		<div class="field">
			<label for="fr-prefix">{t.form.prefix}</label>
			<input id="fr-prefix" name="prefix" class="mono" bind:value={prefix} required
				autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="512" placeholder="RH/" />
			<small class="muted">{t.form.prefixHint}</small>
		</div>
		<fieldset class="acl">
			<legend class="label">{t.form.who}</legend>
			<small class="muted">{t.form.whoHint}</small>
			{#each rows as row, n (n)}
				<div class="acl-row">
					<label class="sr-only" for="fr-kind-{n}">{t.form.kind}</label>
					<select id="fr-kind-{n}" name="acl_kind" value={row.kind} onchange={(e) => setKind(row, e.currentTarget.value as LocalFolderSubject)}>
						{#each kindChoices as k (k)}<option value={k}>{t.kinds[k]}</option>{/each}
					</select>
					{#if row.kind === 'org'}
						<input type="hidden" name="acl_subject" value="" />
						<span class="org">{t.org}</span>
					{:else}
						<label class="sr-only" for="fr-subject-{n}">{t.form.subject}</label>
						<select id="fr-subject-{n}" name="acl_subject" bind:value={row.subject} required>
							<option value="" disabled>{t.form.pick}</option>
							{#each row.kind === 'user' ? userList : groupList as [id, name] (id)}<option value={id}>{name}</option>{/each}
						</select>
					{/if}
					<label class="sr-only" for="fr-level-{n}">{t.form.level}</label>
					<select id="fr-level-{n}" name="acl_level" bind:value={row.level}>
						<option value="read">{t.levels.read}</option>
						<option value="write">{t.levels.write}</option>
					</select>
					<button class="btn small ghost" type="button" disabled={rows.length === 1}
						aria-label={fmt(t.form.removeRow, { name: rowName(row) })} onclick={() => rows.splice(n, 1)}>
						<Icon name="x" size={14} />
					</button>
				</div>
			{/each}
			<button class="btn small" type="button" onclick={addRow} disabled={rows.length >= 200}><Icon name="plus" size={14} /> {t.form.addRow}</button>
		</fieldset>
		<p class="hint">{t.form.rekey}</p>
	</ConfirmDialog>

	{#if removing}
		<ConfirmDialog bind:open={removeOpen} title={fmt(t.remove.title, { prefix: removing.prefix })} action="?/folderDelete"
			fields={{ rule: removing.id }} confirmLabel={t.delete} danger requireText={removing.prefix}>
			<p>{t.remove.body}</p>
		</ConfirmDialog>
	{/if}

	{#if managing}
		<ConfirmDialog bind:open={managerOpen} title={fmt(t.manager.title, { prefix: managing.prefix })} action="?/folderManager"
			fields={{ rule: managing.id }} confirmLabel={t.manager.confirm} ready={managerId !== ''}>
			<fieldset class="acl">
				<legend class="label">{t.form.kind}</legend>
				<label class="check"><input type="radio" name="subject_kind" value="user" bind:group={managerKind} onchange={() => (managerId = '')} /> {t.kinds.user}</label>
				<label class="check"><input type="radio" name="subject_kind" value="group" bind:group={managerKind} onchange={() => (managerId = '')} /> {t.kinds.group}</label>
			</fieldset>
			<div class="field">
				<label for="fm-subject">{t.form.subject}</label>
				<select id="fm-subject" name="subject_id" bind:value={managerId} required>
					<option value="" disabled>{t.form.pick}</option>
					{#each managerKind === 'user' ? userList : groupList as [id, name] (id)}<option value={id}>{name}</option>{/each}
				</select>
			</div>
			<p>{t.manager.body}</p>
		</ConfirmDialog>
	{/if}
{/if}

<style>
	.hint {
		margin: -0.4rem 0 0.6rem;
		font-size: 0.85rem;
	}
	.read-only {
		display: flex;
		align-items: center;
		gap: 0.4rem;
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
	.acl {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
		border: 0;
		padding: 0;
		margin: 0 0 0.75rem;
	}
	.acl-row {
		display: grid;
		grid-template-columns: 7.5rem minmax(0, 1fr) 6.5rem auto;
		gap: 0.4rem;
		align-items: center;
	}
	.acl-row .org {
		padding: 0 0.4rem;
	}
	.acl > .btn {
		align-self: flex-start;
	}
</style>
