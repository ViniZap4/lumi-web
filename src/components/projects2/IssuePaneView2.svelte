<script lang="ts">
  // The issue note view of model 2 (SPEC-PROJECTS-V2 §6.1): the note IS the
  // issue. Its properties header shows type, status, projects (chips), parent,
  // cycle, release, priority, estimate, assignee and dates, with a computed
  // Subissues strip; every edit is ONE `issue.set` through the executor.
  // Keys: j/k field · e / ⏎ edit · i markdown (Nota) · gp the project.
  import { onMount, tick, untrack } from 'svelte';
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { loadNote } from '../../lib/note-content.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import { ProjectsStore2 } from '../../lib/projects2/store.svelte.ts';
  import type { Row } from '../../lib/projects2/types.ts';
  import Picker, { type PickItem } from './Picker.svelte';
  import LabelSuggest from './LabelSuggest.svelte';
  import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';
  import { knownLabels, labelName, labelStyle, labelsDelta, parseTagList, tagsText } from '../../lib/projects2/labels.ts';
  import tp21 from '../../lib/i18n/catalog/p21.ts';

  const paneNotes = usePaneNotes();
  const p: NoteViewProps = $props();
  const readOnly = $derived(books.isReadOnly(p.vaultID));

  const me = untrack(() => {
    const b = books.bookForVault(p.vaultID);
    return (b && books.accounts.get(books.accountKeyOf(b))?.username) || '';
  });
  // The whole book's rows: the issue's own, its parents' and its children.
  const store = new ProjectsStore2(untrack(() => p.vaultID), 'all', me);
  let fm = $state<Record<string, unknown>>({});
  let body = $state('');
  let root = $state<HTMLElement | null>(null);
  let cur = $state(0);
  let editing = $state<{ id: string; draft: string; error?: string } | null>(null);
  let picker = $state<string | null>(null);
  let input = $state<HTMLInputElement | null>(null);

  const meta = $derived(paneNotes().find((n) => n.id === p.noteID) ?? null);
  const row = $derived<Row | null>(store.rows.find((r) => r.path === p.notePath) ?? null);
  const reg = $derived(store.model?.reg ?? null);
  const known = $derived(knownLabels(reg, store.rows));
  const kids = $derived(store.rows.filter((r) => r.parent === p.notePath));
  const title = $derived(String(fm.title ?? p.title ?? ''));
  const html = $derived(renderMarkdown(body.replace(/^\s*#\s[^\n]*\n+/, '')));
  const stem = (x: string): string => (x.split('/').pop() ?? x).replace(/\.md$/, '');
  const nameOf = (path: string | undefined, list: { path: string; title: string }[]): string => (path ? (list.find((x) => x.path === path)?.title ?? stem(path)) : '');

  interface Field {
    id: string;
    label: string;
    kind: 'pick' | 'text';
    value: string;
  }
  const fields = $derived.by((): Field[] => {
    const r = row;
    if (!r || !reg) return [];
    const par = r.parent ? store.rows.find((x) => x.path === r.parent) : null;
    return [
      { id: 'type', label: t.fields.type, kind: 'pick', value: reg.type(r.type)?.name ?? r.type },
      { id: 'status', label: t.fields.status, kind: 'pick', value: reg.status(r.status)?.name ?? r.status },
      { id: 'projects', label: t.fields.projects, kind: 'pick', value: r.projects.map((x) => nameOf(x, store.projects)).join(', ') },
      { id: 'parent', label: t.fields.parent, kind: 'pick', value: par ? `${par.key} ${par.title}` : '' },
      { id: 'cycle', label: t.fields.cycle, kind: 'pick', value: nameOf(r.cycle, store.cycles) },
      { id: 'release', label: t.fields.release, kind: 'pick', value: nameOf(r.release, store.releases) },
      { id: 'priority', label: t.fields.priority, kind: 'text', value: r.priority ?? '' },
      { id: 'est', label: t.fields.est, kind: 'text', value: r.est != null ? String(r.est) : '' },
      { id: 'assignee', label: t.fields.assignee, kind: 'text', value: r.assignee ?? '' },
      { id: 'start', label: t.fields.start, kind: 'text', value: r.start ?? '' },
      { id: 'due', label: t.fields.due, kind: 'text', value: r.due ?? '' },
      { id: 'labels', label: tp21.tags.title, kind: 'text', value: tagsText(r.labels ?? []) },
    ];
  });

  async function reload(): Promise<void> {
    try {
      const r = await loadNote(p.vaultID, p.noteID);
      fm = (r.content.frontmatter as Record<string, unknown> | null) ?? {};
      body = r.content.body ?? '';
    } catch {
      /* offline */
    }
  }
  onMount(() => {
    void reload();
    void store.init();
    if (p.active) void tick().then(() => root?.focus({ preventScroll: true }));
  });
  let seenAt = untrack(() => meta?.updated_at);
  $effect(() => {
    const at = meta?.updated_at;
    if (at && at !== seenAt) {
      seenAt = at;
      void reload();
      void store.reload();
    }
  });

  function start(i: number): void {
    if (readOnly) return void toasts.push(t.issue.readOnly, 'warn');
    const f = fields[i];
    if (!f || !row) return;
    cur = i;
    if (f.kind === 'pick') picker = f.id;
    else {
      editing = { id: f.id, draft: f.value };
      void tick().then(() => input?.focus());
    }
  }

  function commit(): void {
    const e = editing;
    if (!e || !row) return;
    const s = e.draft.trim();
    if (e.id === 'labels') {
      editing = null;
      const d = labelsDelta(row.labels ?? [], parseTagList(s, reg));
      if (d.add.length || d.remove.length) void store.setMany([row], 'labels', d, tp21.tags.updated).then(() => root?.focus({ preventScroll: true }));
      else root?.focus({ preventScroll: true });
      return;
    }
    let value: unknown = s === '' ? null : s;
    if (e.id === 'est' && s !== '') {
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0 || n > 1000) return void (e.error = t.issue.errEst);
      value = n;
    }
    if ((e.id === 'start' || e.id === 'due') && s !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return void (e.error = t.issue.errDate);
    if (e.id === 'priority' && s !== '' && !/^p[0-3]$/.test(s)) return void (e.error = t.issue.errPriority);
    if (e.id === 'assignee' && typeof value === 'string') value = value.replace(/^@/, '');
    editing = null;
    void store.setMany([row], e.id, value, fmt(t.issue.updated, { field: fields.find((f) => f.id === e.id)?.label ?? e.id })).then(() => root?.focus({ preventScroll: true }));
  }

  const pk = $derived.by((): { title: string; items: PickItem[]; multi?: boolean; checked?: string[]; current?: string } | null => {
    if (!picker || !row || !reg) return null;
    switch (picker) {
      case 'type':
        return { title: t.picker.type, items: [...reg.types].sort((a, b) => a.level - b.level).map((x) => ({ id: x.id, label: x.name, hint: 'L' + x.level })), current: reg.type(row.type)?.id };
      case 'status':
        return { title: t.picker.status, items: reg.statuses.map((s) => ({ id: s.id, label: s.name, cat: s.category })), current: reg.status(row.status)?.id };
      case 'projects':
        return { title: t.picker.projects, multi: true, items: store.projectChoices().map((x) => ({ id: x.path, label: x.title })), checked: row.projects };
      case 'parent': {
        const lvl = reg.level(row.type).level;
        return { title: t.picker.parent, items: [{ id: '', label: t.issue.none }, ...store.rows.filter((x) => x.path !== row.path && reg.level(x.type).level < lvl).map((x) => ({ id: x.key || x.path, label: `${x.key} ${x.title}` }))], current: '' };
      }
      case 'cycle':
        return { title: t.picker.cycle, items: [{ id: '', label: t.picker.noCycle }, ...store.cycleChoices().map((c) => ({ id: c.path, label: c.title }))], current: row.cycle ?? '' };
      default:
        return { title: t.picker.release, items: [{ id: '', label: t.picker.noRelease }, ...store.releaseChoices().map((c) => ({ id: c.path, label: c.title }))], current: row.release ?? '' };
    }
  });

  function close(): void {
    picker = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  function picked(id: string): void {
    const f = picker;
    close();
    if (!f || !row) return;
    const lbl = fmt(t.issue.updated, { field: fields.find((x) => x.id === f)?.label ?? f });
    void store.setMany([row], f, id === '' ? null : id, lbl);
  }

  function projectsPicked(ids: string[]): void {
    close();
    if (!row) return;
    if (!ids.length) return void toasts.push(t.picker.needOne, 'warn');
    const had = new Set(row.projects);
    const add = ids.filter((x) => !had.has(x));
    const remove = [...had].filter((x) => !ids.includes(x));
    if (add.length || remove.length) void store.setMany([row], 'projects', { add, remove }, fmt(t.issue.updated, { field: t.fields.projects }));
  }

  function release(): void {
    adoptHost.open({ vaultID: p.vaultID, notePath: p.notePath, noteID: p.noteID, mode: 'release', ondone: () => void store.reload() });
  }

  let gPending = false;
  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || picker || editing) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, a[href], .ip-body')) return;
    const g = gPending;
    gPending = false;
    switch (e.key) {
      case 'j':
        cur = Math.min(fields.length - 1, cur + 1);
        break;
      case 'k':
        cur = Math.max(0, cur - 1);
        break;
      case 'e':
      case 'Enter':
        start(cur);
        break;
      case 'g':
        gPending = true;
        break;
      case 'p':
        if (!g) return;
        openPath(row?.projects[0]);
        break;
      case 'i':
        p.onsource?.();
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  function openPath(path: string | undefined): void {
    const id = path ? paneNotes().find((n) => n.path === path)?.id : null;
    if (id) p.opennote?.(id, false);
  }

  function bodyClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    e.preventDefault();
    p.onlink?.(a.getAttribute('href') ?? '', e);
  }

  const legend = $derived({ mode: t.issue.legendMode, items: [{ keys: 'j k', label: t.issue.fieldsKey }, { keys: 'e ⏎', label: t.issue.edit }, { keys: 'gp', label: t.issue.openProject }, { keys: 'i', label: t.issue.markdown }] });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<section class="ip" data-space-leader bind:this={root} tabindex="0" onkeydown={onkey} use:legendWhileFocused={legend} aria-label={`${fmt(t.issue.aria, { key: row?.key ?? '' })} ${title}`} data-testid="issue2-view">
  <header class="ip-bar">
    {#if row}<span class="ip-key">{row.key}</span>{/if}
    <span class="ip-sp"></span>
    {#if row && !readOnly}<button type="button" class="ui-btn ghost sm" onclick={release} title={tp21.release.buttonTitle} data-testid="issue-release">{tp21.release.button}</button>{/if}
    {#if p.onsource}<button type="button" class="ui-btn ghost sm" onclick={() => p.onsource?.()} title={t.issue.editMarkdown}>{t.issue.note}</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>
  <div class="ip-scroll">
    <article class="ip-page">
      <h1 class="ip-title">{title}</h1>
      {#if store.error && !row}<p class="ip-err" role="alert">{store.error}</p>{/if}
      {#if fields.length}
        <dl class="ip-props" aria-label={t.issue.fieldsKey}>
          {#each fields as f, i (f.id)}
            <div class="ip-f" class:cur={i === cur}>
              <dt>{f.label}</dt>
              <dd>
                {#if editing?.id === f.id}
                  <input bind:this={input} bind:value={editing.draft} type="text" aria-label={f.label} placeholder={f.id === 'labels' ? tp21.tags.edit : undefined} onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { e.preventDefault(); editing = null; root?.focus(); } }} />
                  {#if f.id === 'labels'}<LabelSuggest {input} {known} {reg} onapply={(x) => { if (editing) editing.draft = x; }} />{/if}
                  {#if editing.error}<span class="ip-ferr" role="alert">{editing.error}</span>{/if}
                {:else}
                  <button type="button" onclick={() => { cur = i; start(i); }} tabindex="-1">
                    {#if f.id === 'projects' && row}{#each row.projects as pp (pp)}<span class="chip">{nameOf(pp, store.projects)}</span>{/each}{#if !row.projects.length}<span class="none">{t.issue.none}</span>{/if}
                    {:else if f.id === 'labels' && row}{#each row.labels ?? [] as l (l)}<span class="chip tag" style={labelStyle(reg, l)} data-testid="issue-tag">#{labelName(reg, l)}</span>{/each}{#if !row.labels?.length}<span class="none">{tp21.tags.none}</span>{/if}
                    {:else if f.value}{f.value}{:else}<span class="none">{t.issue.none}</span>{/if}
                  </button>
                {/if}
              </dd>
            </div>
          {/each}
        </dl>
      {:else if store.loading}
        <p class="ip-load" aria-busy="true">{t.issue.loading}</p>
      {/if}
      {#if kids.length}
        <section class="ip-kids" aria-label={t.issue.subissues}>
          <h2>{t.issue.subissues} <span>{fmt(t.issue.progress, { done: kids.filter((k) => k.category === 'done').length, leaves: kids.length })}</span></h2>
          <ul>{#each kids as k (k.path)}<li><button type="button" onclick={() => openPath(k.path)}><span class="kk">{k.key}</span> {k.title} <span class="ks" data-cat={k.category}>{reg?.status(k.status)?.name ?? k.status}</span></button></li>{/each}</ul>
        </section>
      {/if}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      {#if p.bodyEditor}
        {@const Editor = p.bodyEditor}
        <Editor vaultID={p.vaultID} noteID={p.noteID} {body} {readOnly} onlink={p.onlink} />
      {:else}
        <div class="ip-body rendered lumi-prose" onclick={bodyClick}>{@html html}</div>
      {/if}
    </article>
  </div>
  {#if picker && pk}
    <Picker title={pk.title} items={pk.items} multi={pk.multi} checked={pk.checked} current={pk.current} onpick={picked} onconfirm={projectsPicked} onclose={close} />
  {/if}
</section>

<style>
  .ip { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; background: var(--surface-0); position: relative; }
  .ip-bar { display: flex; align-items: center; gap: var(--sp-2); min-height: 36px; padding: 3px 8px 3px 14px; box-sizing: border-box; border-bottom: 1px solid var(--hairline); font-size: var(--text-sm); }
  .ip-key { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--accent-ink, var(--accent)); background: var(--accent-wash); border-radius: 5px; padding: 1px 6px; }
  .ip-sp { flex: 1; }
  .ip-scroll { flex: 1; min-height: 0; overflow: auto; padding: var(--sp-5) clamp(var(--sp-4), 3vw, var(--sp-6)) var(--sp-7); }
  .ip-page { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; }
  .ip-title { margin: 0 0 var(--sp-3); font-size: 2.05em; line-height: 1.12; font-weight: 720; letter-spacing: -0.028em; color: var(--md-heading); text-wrap: balance; }
  .ip-props { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 2px var(--sp-4); margin: 0 0 var(--sp-4); padding-bottom: var(--sp-3); border-bottom: 1px solid var(--hairline); }
  .ip-f { position: relative; display: flex; align-items: baseline; gap: 8px; padding: 3px 6px; border-radius: var(--radius); min-height: 26px; }
  .ip-f.cur { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  dt { width: 9ch; flex: none; font-size: var(--text-xs); color: var(--ink-3); }
  dd { margin: 0; min-width: 0; font-size: var(--text-sm); }
  dd button { all: unset; cursor: pointer; display: inline-flex; flex-wrap: wrap; gap: 4px; max-width: 100%; }
  dd button:focus-visible { box-shadow: var(--focus-ring); border-radius: 4px; }
  dd input { all: unset; border-bottom: 1px solid var(--accent); width: 100%; font-size: var(--text-sm); }
  .none { color: var(--ink-3); }
  .chip.tag { color: var(--tag, var(--ink-2)); background: color-mix(in oklch, var(--tag, var(--ink-3)) 14%, transparent); }
  .chip { font-size: 11px; padding: 0 6px; border-radius: 8px; background: var(--surface-2); color: var(--ink-2); }
  .ip-ferr, .ip-err { color: var(--color-warning); font-size: var(--text-xs); }
  .ip-load { color: var(--ink-3); font-size: var(--text-sm); }
  .ip-kids { margin: 0 0 var(--sp-4); }
  .ip-kids h2 { margin: 0 0 4px; font-size: var(--text-xs); text-transform: uppercase; letter-spacing: var(--tracking-caps); color: var(--ink-3); font-weight: 600; }
  .ip-kids h2 span { text-transform: none; letter-spacing: 0; margin-left: 6px; }
  .ip-kids ul { list-style: none; margin: 0; padding: 0; }
  .ip-kids li button { all: unset; cursor: pointer; display: flex; gap: 8px; padding: 3px 4px; font-size: var(--text-sm); width: 100%; box-sizing: border-box; border-radius: var(--radius); }
  .ip-kids li button:hover, .ip-kids li button:focus-visible { background: var(--surface-2); }
  .kk { font-family: var(--font-mono); font-size: 11px; color: var(--ink-3); }
  .ks { margin-left: auto; font-size: 11px; color: var(--ink-3); }
  .ip-body { outline: none; }
</style>
