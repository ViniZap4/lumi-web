<script lang="ts">
  // An issue's supporting notes (docs/briefs/issue-model.md §3.5, LUMI-172):
  // the notes its text links (wikilinks, relative .md links), each a panel
  // row (`data-prow="note"`, Enter opens), plus "Vincular nota" (a picker
  // over the book's notes) and "Nova nota" (created beside the board, then
  // linked). Several notes per issue. Shared by the panel's issue shapes;
  // a lazy chunk. It never writes: the host appends the link as one edit.
  import { tick } from 'svelte';
  import { noteLinksIn } from '../../lib/panel-body.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import type { NoteSummary } from '../../lib/types.ts';
  import NoteIcon from '../NoteIcon.svelte';
  import Picker from '../projects2/Picker.svelte';
  import tk from '../../lib/i18n/catalog/kanban.ts';

  interface Props {
    /** The issue's text (a card's whole text). */
    text: string;
    editable: boolean;
    vaultID?: string | null;
    /** The host note (the board): relative links resolve from its folder. */
    boardPath?: string;
    bookNotes?: readonly NoteSummary[] | null;
    linkFor?: (id: string) => string | null;
    onlink?: (href: string, e: MouseEvent) => void;
    /** Append one link line to the issue's text (one edit). */
    onappend: (link: string) => void;
    /** Hand the keyboard back to the panel. */
    onback: () => void;
  }
  const { text, editable, vaultID = null, boardPath = '', bookNotes = null, linkFor, onlink, onappend, onback }: Props = $props();
  const paneNotes = usePaneNotes();
  const allNotes = $derived(bookNotes ?? paneNotes());

  // ---- supporting notes (issue-model §3.5) -------------------------------------
  const boardDir = $derived(boardPath.includes('/') ? boardPath.slice(0, boardPath.lastIndexOf('/')) : '');
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  function resolveNote(target: string): NoteSummary | null {
    const t = target.replace(/\.md$/, '');
    const ft = fold(t);
    const byPath = (p: string) => allNotes.find((n) => fold(n.path.replace(/\.md$/, '')) === fold(p)) ?? null;
    return (
      byPath(t) ??
      (boardDir ? byPath(`${boardDir}/${t}`) : null) ??
      allNotes.find((n) => fold((n.path.split('/').pop() ?? '').replace(/\.md$/, '')) === ft) ??
      allNotes.find((n) => fold(n.title) === ft) ??
      null
    );
  }
  const support = $derived(noteLinksIn(text).map((l) => ({ ...l, note: resolveNote(l.target) })));
  let picking = $state(false);
  let creating = $state(false);
  let newTitle = $state('');
  let newEl = $state<HTMLInputElement | null>(null);
  const pickItems = $derived(
    allNotes
      .filter((n) => n.path !== boardPath && !support.some((s) => s.note?.id === n.id))
      .slice(0, 2000)
      .map((n) => ({ id: n.id, label: n.title || n.path, hint: n.path.includes('/') ? n.path.slice(0, n.path.lastIndexOf('/')) : '' })),
  );
  function linkTo(n: Pick<NoteSummary, 'id' | 'path' | 'title'>): string {
    const own = linkFor?.(n.id);
    if (own) return own;
    const stem = (n.path.split('/').pop() ?? n.path).replace(/\.md$/, '');
    const unique = allNotes.filter((x) => fold((x.path.split('/').pop() ?? '').replace(/\.md$/, '')) === fold(stem)).length <= 1;
    return `[[${unique ? stem : n.path.replace(/\.md$/, '')}]]`;
  }
  function linkPicked(id: string): void {
    picking = false;
    const n = allNotes.find((x) => x.id === id);
    if (!n) return;
    onappend(linkTo(n));
    toasts.push(tk.detail.linked, 'info');
    void tick().then(() => onback());
  }
  function startCreate(): void {
    creating = true;
    newTitle = '';
    void tick().then(() => {
      newEl?.focus();
      newEl?.select();
    });
  }
  async function createLinked(): Promise<void> {
    const title = newTitle.replace(/[\\/:*?"<>|[\]#^]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!title || !vaultID) return;
    creating = false;
    try {
      const { createNote } = await import('../../lib/templates/templates.ts');
      const path = (boardDir ? `${boardDir}/` : '') + `${title}.md`;
      const r = await createNote(vaultID, { path, text: `# ${title}\n`, rules: true });
      onappend(linkTo({ id: r.id ?? '', path: (r as { path?: string }).path ?? path, title }));
      toasts.push(tk.detail.createdNote, 'info');
    } catch (e) {
      toasts.push(e instanceof Error && e.message ? e.message : tk.detail.createFailed, 'warn');
    }
    void tick().then(() => onback());
  }
  function onNewKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      void createLinked();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      creating = false;
      onback();
    }
  }
  function openNote(s: { target: string }, e: MouseEvent): void {
    onlink?.(`[[${s.target}]]`, e);
  }

</script>

  <section class="kbd-sec" aria-label={tk.detail.support} data-testid="kanban-support-notes">
    <h4>{tk.detail.support}{#if support.length}<small>{support.length}</small>{/if}</h4>
    {#each support as s (s.target)}
      <button type="button" class="kbd-note" class:missing={!s.note} data-prow="note" data-prow-id="n:{s.target}" onclick={(e) => openNote(s, e)}>
        <NoteIcon kind="markdown" size={13} />
        <span class="t">{s.note?.title || s.target}</span>
        {#if s.note}<span class="p">{s.note.path.replace(/\.md$/, '')}</span>{:else}<span class="p">{tk.detail.missing}</span>{/if}
      </button>
    {/each}
    {#if creating}
      <input class="kbd-new" bind:this={newEl} bind:value={newTitle} onkeydown={onNewKey} onblur={() => (creating = false)} placeholder={tk.detail.newNotePlaceholder} aria-label={tk.detail.newNotePlaceholder} />
    {:else}
      <button type="button" class="kbd-act" data-prow="action" data-prow-id="link" disabled={!editable} onclick={() => (picking = true)} data-testid="kanban-link-note">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        {tk.detail.linkNote}
      </button>
      {#if vaultID}
        <button type="button" class="kbd-act" data-prow="action" data-prow-id="new" disabled={!editable} onclick={startCreate} data-testid="kanban-new-note">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9.5 2H4.5A1.5 1.5 0 003 3.5v9A1.5 1.5 0 004.5 14h3M9.5 2L13 5.5V8M9.5 2v3.5H13M11.5 10v4M9.5 12h4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          {tk.detail.newNote}
        </button>
      {/if}
    {/if}
  </section>
{#if picking}
<Picker title={tk.detail.linkNote} items={pickItems} empty={tk.detail.noNotes} onpick={linkPicked} onclose={() => { picking = false; onback(); }} />
{/if}

<style>
  .kbd-sec { display: grid; gap: 4px; border-top: 1px solid var(--hairline-soft, var(--hairline)); padding-top: 8px; }
  .kbd-sec h4 { margin: 0 0 2px; display: flex; align-items: center; gap: 6px; font: 10.5px var(--font-mono); color: var(--ink-3); font-weight: 500; text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .kbd-sec h4 small { padding: 0 5px; border-radius: 6px; background: var(--surface-2); color: var(--ink-2); }
  .kbd-note { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; padding: 2px 6px; margin: 0 -6px; border-radius: 6px; cursor: pointer; font-size: var(--text-sm); color: var(--ink-1, var(--color-text)); }
  .kbd-note:hover { background: var(--surface-2); }
  .kbd-note .t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kbd-note .p { margin-left: auto; font: 10.5px var(--font-mono); color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 45%; }
  .kbd-note.missing .t { color: var(--ink-3); text-decoration: line-through dotted; }
  .kbd-new { width: 100%; box-sizing: border-box; height: 26px; padding: 0 8px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: var(--color-background); color: var(--color-text); font: inherit; font-size: var(--text-sm); }
  .kbd-new:focus { outline: none; border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--ring); }
  .kbd-act { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; padding: 2px 6px; margin: 0 -6px; border-radius: 6px; cursor: pointer; font-size: var(--text-sm); color: var(--accent); }
  .kbd-act:hover:not(:disabled) { background: var(--surface-2); }
  .kbd-act:disabled { color: var(--ink-3); cursor: default; }
</style>
