<script lang="ts">
  // The generic "visão de tabela" note view (SPEC-PROJECTS §4.5; lazy,
  // registered in lib/structured-views.ts): a note with frontmatter
  // `lumi-view: table` + `columns: [...]` lists the frontmatter of the
  // notes of its folder (or of a hand-written `folder:`) as a sortable
  // table. Read-only: the definition is edited in Source; click (or
  // j/k + Enter) opens a row, Ctrl/⌘-click in a split.
  import { untrack } from 'svelte';
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { loadNote } from '../../lib/note-content.ts';
  import { tableDef, tableSources, rowOf, sortRows, columnLabel, type TableRow } from '../../lib/projects/table-view-model.ts';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  // A cross-book pane's views resolve in that pane's book (SPEC-PARTE2 §3.1).
  const paneNotes = usePaneNotes();

  const p: NoteViewProps = $props();

  const MAX = 300;
  let fm = $state.raw<Record<string, unknown> | null>(null);
  let rows = $state.raw<TableRow[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let sortCol = $state('');
  let sortDir = $state<1 | -1>(1);
  let sel = $state(0);
  let root = $state<HTMLElement | null>(null);

  // The definition: this note's frontmatter.
  $effect(() => {
    void p.body;
    const ctl = new AbortController();
    loadNote(p.vaultID, p.noteID, ctl.signal).then(
      (n) => (fm = n.content.frontmatter ?? {}),
      (e) => !ctl.signal.aborted && (error = (e as Error).message),
    );
    return () => ctl.abort();
  });

  const def = $derived(tableDef(fm, p.notePath));
  const listSig = $derived(paneNotes().map((n) => n.path + '\u0000' + n.updated_at).join('|'));

  // Rows: the frontmatter of every note of the folder (bounded, 6 at a time).
  $effect(() => {
    void listSig;
    const d = def;
    if (!fm) return;
    const ctl = new AbortController();
    const metas = untrack(() => paneNotes());
    const paths = tableSources(metas.map((n) => n.path), d, p.notePath).slice(0, MAX);
    const byPath = new Map(metas.map((n) => [n.path, n]));
    loading = true;
    void (async () => {
      const out: TableRow[] = new Array(paths.length);
      let next = 0;
      const worker = async () => {
        while (next < paths.length && !ctl.signal.aborted) {
          const i = next++;
          const meta = byPath.get(paths[i])!;
          try {
            const n = await loadNote(p.vaultID, meta.id, ctl.signal);
            out[i] = rowOf(meta.id, meta.path, n.content.frontmatter ?? {}, d.columns, { updated_at: meta.updated_at, title: meta.title });
          } catch {
            out[i] = rowOf(meta.id, meta.path, null, d.columns, { updated_at: meta.updated_at, title: meta.title });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, paths.length) }, worker));
      if (ctl.signal.aborted) return;
      rows = out.filter(Boolean);
      loading = false;
    })();
    return () => ctl.abort();
  });

  const shown = $derived(sortCol ? sortRows(rows, sortCol, sortDir) : rows);

  function sortBy(c: string): void {
    if (sortCol === c) sortDir = sortDir === 1 ? -1 : 1;
    else {
      sortCol = c;
      sortDir = 1;
    }
  }

  function openRow(r: TableRow, split = false): void {
    p.openLink('/' + r.path, split ? 'vsplit' : 'current');
  }

  function onkey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'j' || e.key === 'ArrowDown') sel = Math.min(shown.length - 1, sel + 1);
    else if (e.key === 'k' || e.key === 'ArrowUp') sel = Math.max(0, sel - 1);
    else if (e.key === 'Enter' && shown[sel]) openRow(shown[sel]);
    else return;
    e.preventDefault();
    e.stopPropagation();
    root?.querySelector<HTMLElement>(`[data-r="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section class="tv" bind:this={root} tabindex="0" onkeydown={onkey} aria-label={tp.table.aria} data-testid="table-view">
  <header class="tv-head">
    <h2 class="tv-title">{p.title ?? ''}</h2>
    <span class="tv-src" title={tp.table.source}>{def.folder || tp.table.root} · {plural(tp.table.notes, shown.length, { n: shown.length + (rows.length >= MAX ? '+' : '') })}</span>
    <span class="tv-spacer"></span>
    {#if p.onsource}<button type="button" class="ui-btn ghost sm" onclick={() => p.onsource?.()} title={tp.table.editDef}>{tp.table.src}</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>
  {#if error}<p class="tv-err" role="alert">{error}</p>{/if}
  {#if loading && !rows.length}
    <p class="tv-empty">{tp.table.loading}</p>
  {:else if !shown.length}
    <p class="tv-empty">{fmt(tp.table.noNotes, { folder: def.folder || tp.table.root })}</p>
  {:else}
    <div class="tv-wrap">
      <table>
        <thead>
          <tr>
            {#each def.columns as c (c)}
              <th scope="col" aria-sort={sortCol === c ? (sortDir === 1 ? 'ascending' : 'descending') : 'none'}>
                <button type="button" onclick={() => sortBy(c)}>{columnLabel(c)}{#if sortCol === c}<span aria-hidden="true" class="arrow">{sortDir === 1 ? '↑' : '↓'}</span>{/if}</button>
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each shown as r, i (r.path)}
            <tr class:sel={i === sel} data-r={i} onclick={(e) => { sel = i; openRow(r, e.metaKey || e.ctrlKey); }} data-testid="table-view-row">
              {#each def.columns as c, ci (c)}
                <td class:first={ci === 0}>{r.cells[c]}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .tv { display: flex; flex-direction: column; min-height: 0; height: 100%; outline: none; }
  .tv-head { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--hairline-soft); min-height: var(--notebar-h, 36px); min-width: 0; }
  .tv-title { margin: 0; font-size: var(--text-sm); font-weight: 600; color: var(--ink-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tv-src { font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tv-spacer { flex: 1; }
  .tv-err { color: var(--color-warning); font-size: var(--text-sm); margin: var(--sp-2) var(--sp-4) 0; }
  .tv-empty { color: var(--ink-3); font-size: var(--text-sm); text-align: center; margin: var(--sp-6) auto; }
  .tv-wrap { flex: 1; overflow: auto; min-height: 0; }
  table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
  th { position: sticky; top: 0; background: var(--surface-0); border-bottom: 1px solid var(--hairline); text-align: left; padding: 0; white-space: nowrap; }
  th button { font: inherit; font-size: var(--text-xs); font-weight: 600; color: var(--ink-3); background: none; border: 0; padding: var(--sp-2) var(--sp-3); width: 100%; text-align: left; cursor: pointer; text-transform: uppercase; letter-spacing: 0.04em; }
  th button:hover { color: var(--ink-1); }
  .arrow { margin-left: 4px; color: var(--accent); }
  td { padding: 6px var(--sp-3); border-bottom: 1px solid var(--hairline-soft); color: var(--ink-2); white-space: nowrap; max-width: 32ch; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
  td.first { color: var(--ink-1); white-space: normal; min-width: 16ch; }
  tr { cursor: pointer; }
  tr:hover td { background: var(--surface-1); }
  tr.sel td { background: var(--tint-active); }
</style>
