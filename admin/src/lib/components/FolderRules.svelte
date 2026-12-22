<script lang="ts">
	// Restricted folders of a book (SPEC-ENTERPRISE §8.9, §15.1): prefix, subjects with their level, note count, and the
	// rule writes (create, delete, add a manager), offered on group and org books only: a standard
	// book, a personal book and a one-way mirror are read-only states, not errors. Never a note path below a
	// prefix: the admin API does not send one. The panel never edits a rule's allow-list: the admin route only creates,
	// and the book's own managers change the list through the app. Every write goes through ConfirmDialog (step-up on 428, typed prefix on
	// delete); the server stays the authority (`rule_lockout`, `rule_exists`, `invalid_prefix`).
	import type { BookKind, FolderACL, FolderRule, LocalFolderSubject } from '../enterprise.ts';
	import { folderWrites, rowsOf, subjectName, type ACLRow, type FolderState, type SubjectNames } from '../folders.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import Icon from './Icon.svelte';
	import Panel from './Panel.svelte';
	import Row from './Row.svelte';
	import Rows from './Rows.svelte';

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

	/** A person is just a name; anything else says what it is. */
	const kindWord = (k: FolderACL['subjectKind']) => (k === 'user' || k === 'org' ? '' : t.kinds[k].toLocaleLowerCase(i.locale));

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

{#snippet add()}<button class="btn small" type="button" onclick={openCreate}>{t.add}</button>{/snippet}

<Panel id="book-folders-title" title={t.title} action={writable ? add : undefined}>
	{#if folders.state === 'personal'}
		<p><Icon name="lock" size={14} /> {t.personal}</p>
	{:else if folders.state === 'unavailable'}
		<p>{t.unavailable}</p>
	{:else if folders.state === 'error'}
		<p role="alert"><span class="err"><Icon name="alert" size={14} /> {t.error}</span></p>
	{:else}
		{#if readOnlyNote}<p class="read-only"><Icon name="lock" size={14} /> {readOnlyNote}</p>{/if}
		{#if folders.rules.length === 0}
			<p>{t.emptyTitle}. {t.emptyDesc}</p>
		{:else}
			<Rows cols={[t.prefix, t.notes, t.subjects, t.actions]} end={writable ? 'actions' : 'none'}>
				{#each folders.rules as r (r.id)}
					<Row label={r.prefix} data-copy={r.id} actions={writable ? [
						{ label: t.addManager, run: () => { managing = r; managerKind = 'user'; managerId = ''; managerOpen = true; } },
						{ label: t.delete, key: 'd', danger: true, run: () => { removing = r; removeOpen = true; } }
					] : []}>
						{#snippet icon()}<span class="glyph"><Icon name="lock" /></span>{/snippet}
						{r.prefix}
						{#snippet value()}{f.plural(t.noteCount, r.notes)}{/snippet}
						{#snippet why()}
							{#each r.acl as a, n (n)}
								<span class="who">{#if kindWord(a.subjectKind)}{kindWord(a.subjectKind)}{' '}{/if}{#if a.subjectKind === 'group' && a.subjectId}<a href="/grupos/{a.subjectId}">{subjectName(a, names)}</a>{:else if a.subjectKind === 'user' && a.subjectId}<a href="/usuarios/{a.subjectId}">{subjectName(a, names)}</a>{:else}<span class:mono={a.subjectRef !== null}>{subjectName(a, names)}</span>{/if}: {t.levels[a.level]}</span>
							{:else}{t.ownerOnly}{/each}
						{/snippet}
					</Row>
				{/each}
			</Rows>
		{/if}
		<p>{t.hint}{#if writable}{' '}{t.managedInApp}{/if}</p>
	{/if}
</Panel>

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
	.err {
		color: var(--color-error);
	}
	.who:not(:last-child)::after {
		content: ' · ';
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
