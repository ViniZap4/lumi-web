<script lang="ts">
  // The issue note view (projects v2 §2: "cada issue pode ser uma nota"):
  // the issue's fields as a properties header (status, responsável,
  // estimativa, prioridade, prazo, início, alvo, rótulos, épico, marco;
  // sprint and lane from its card), then the body. Every field edit is
  // ONE `issue.set` (one changeset, "Desfazer" in the toast); a status
  // edit also moves the card on its board (SPEC-PROJECTS §3.1).
  //
  // Keys: j/k field · e / ⏎ edit (⏎ commits, Esc cancels) · gp the
  // project · i the markdown (Nota) · the body's links as usual.
  import { onMount, tick, untrack } from 'svelte';
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { loadNote } from '../../lib/note-content.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { ISSUE_FIELDS, fieldText, parseFieldInput, issueKeyOf, projectOfIssue, type IssueFieldDef } from '../../lib/projects/issue-fields.ts';
  import { setIssueField } from '../../lib/projects/issue-ops.ts';
  import { listIssues, type Issue } from '../../lib/projects/api.ts';

  const p: NoteViewProps = $props();
  const readOnly = $derived(books.isReadOnly(p.vaultID));

  let fm = $state<Record<string, unknown>>({});
  let loaded = $state(false);
  let info = $state<Issue | null>(null);
  let statuses = $state<string[]>([]);
  const meta = $derived(notes.list.find((n) => n.id === p.noteID) ?? null);
  const project = $derived(projectOfIssue(p.notePath, notes.list));
  const key = $derived(issueKeyOf(p.notePath));

  async function reload(): Promise<void> {
    try {
      const r = await loadNote(p.vaultID, p.noteID);
      fm = (r.content.frontmatter as Record<string, unknown> | null) ?? {};
      loaded = true;
    } catch {
      loaded = true;
    }
    if (project) {
      try {
        const all = await listIssues(p.vaultID, project);
        info = all.find((i) => i.path === p.notePath) ?? null;
        statuses = [...new Set(all.map((i) => i.status).filter((s): s is string => !!s))];
      } catch {
        /* offline: the header still shows the frontmatter */
      }
    }
  }
  onMount(() => {
    void reload();
    if (p.active) void tick().then(() => root?.focus({ preventScroll: true }));
  });
  // The note changed (feed, another pane, our own issue.set).
  let seenAt = untrack(() => meta?.updated_at);
  $effect(() => {
    const at = meta?.updated_at;
    if (at && at !== seenAt) {
      seenAt = at;
      void reload();
    }
  });

  const body = $derived(p.body.replace(/^\s*#\s[^\n]*\n+/, ''));
  const html = $derived(renderMarkdown(body));
  const title = $derived(String(fm.title ?? p.title ?? ''));

  // ---- field cursor and inline edit --------------------------------------------------
  let cur = $state(0);
  let editing = $state<{ f: IssueFieldDef; draft: string } | null>(null);
  let root = $state<HTMLElement | null>(null);
  let input = $state<HTMLInputElement | HTMLSelectElement | null>(null);
  let flashField = $state<string | null>(null);

  function startEdit(i: number): void {
    if (readOnly) return void toasts.push('Somente leitura.', 'warn');
    const f = ISSUE_FIELDS[i];
    if (!f || f.readonly) return;
    cur = i;
    editing = { f, draft: fieldText(f, fm[f.id]) };
    void tick().then(() => {
      input?.focus();
      if (input instanceof HTMLInputElement) input.select();
    });
  }
  async function commit(): Promise<void> {
    const e = editing;
    if (!e) return;
    editing = null;
    const parsed = parseFieldInput(e.f, e.draft);
    if ('error' in parsed) return void toasts.push(parsed.error, 'warn');
    if (JSON.stringify(parsed.value ?? null) === JSON.stringify(fm[e.f.id] ?? null)) return void root?.focus({ preventScroll: true });
    // Optimistic: show it now; the next read confirms.
    fm = { ...fm, [e.f.id]: parsed.value ?? undefined };
    flashField = e.f.id;
    setTimeout(() => (flashField = null), 700);
    if (e.f.id === "lane") return;
    const r = await setIssueField(p.vaultID, p.notePath, e.f.id, parsed.value, () => void reload());
    if (!r.ok) {
      toasts.push(r.error, 'warn');
      void reload();
    }
    root?.focus({ preventScroll: true });
  }
  function onEditKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      editing = null;
      root?.focus({ preventScroll: true });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void commit();
    }
  }

  let gPending = false;
  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || editing) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, a[href], .ip-body')) return;
    const g = gPending;
    gPending = false;
    switch (e.key) {
      case 'j': case 'ArrowDown': cur = Math.min(ISSUE_FIELDS.length - 1, cur + 1); break;
      case 'k': case 'ArrowUp': cur = Math.max(0, cur - 1); break;
      case 'e': case 'Enter': startEdit(cur); break;
      case 'g':
        gPending = true;
        break;
      case 'p':
        if (!g) return;
        openProject();
        break;
      case 'i':
        p.onsource?.();
        break;
      default:
        return;
    }
    e.preventDefault();
  }
  function openProject(): void {
    const id = project ? notes.list.find((n) => n.path === project)?.id : null;
    if (id) p.opennote?.(id, false);
  }
  const legend = { mode: 'issue', items: [
    { keys: 'j k', label: 'campos' }, { keys: 'e ⏎', label: 'editar' }, { keys: 'gp', label: 'projeto' }, { keys: 'i', label: 'markdown' },
  ] };
  function bodyClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    e.preventDefault();
    p.onlink?.(a.getAttribute('href') ?? '', e);
  }
  const projectName = $derived.by(() => {
    if (!project) return null;
    const t = notes.list.find((n) => n.path === project)?.title;
    return t && t !== 'project' ? t : (project.replace(/\/?project\.md$/, '').split('/').pop() ?? 'Projeto');
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<section class="ip" bind:this={root} tabindex="0" onkeydown={onkey} use:legendWhileFocused={legend} aria-label="Issue {key ?? ''} {title}" data-testid="issue-view">
  <header class="ip-bar">
    {#if projectName}<button type="button" class="ip-crumb" onclick={openProject} title="Abrir projeto (gp)">{projectName}</button><span class="ip-sep">›</span>{/if}
    {#if key}<span class="ip-key">{key}</span>{/if}
    <span class="ip-spacer"></span>
    {#if p.onsource}<button type="button" class="ui-btn ghost sm" onclick={() => p.onsource?.()} title="Editar o markdown (i)">Nota</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>
  <div class="ip-scroll">
    <article class="ip-page">
      <h1 class="ip-title" data-vt-target="note-title">{title}</h1>
      <dl class="props" class:loading={!loaded} data-testid="issue-props">
        {#each ISSUE_FIELDS as f, i (f.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div class="prop" class:cur={i === cur} class:flash={flashField === f.id} role="presentation" onclick={() => { cur = i; startEdit(i); }}>
            <dt>{f.label}</dt>
            <dd>
              {#if editing && editing.f.id === f.id}
                {#if f.kind === 'status'}
                  <input bind:this={input} bind:value={editing.draft} onkeydown={onEditKey} onblur={() => void commit()} list="ip-statuses" aria-label={f.label} />
                  <datalist id="ip-statuses">{#each statuses as s (s)}<option value={s}></option>{/each}</datalist>
                {:else if f.kind === 'priority'}
                  <select bind:this={input} bind:value={editing.draft} onkeydown={onEditKey} onblur={() => void commit()} aria-label={f.label}>
                    <option value="">—</option><option value="p1">p1</option><option value="p2">p2</option><option value="p3">p3</option>
                  </select>
                {:else}
                  <input bind:this={input} bind:value={editing.draft} onkeydown={onEditKey} onblur={() => void commit()} aria-label={f.label} placeholder={f.placeholder} type={f.kind === 'date' ? 'date' : 'text'} />
                {/if}
              {:else}
                {@const v = f.id === 'sprint' ? (info?.sprint ? info.sprint.replace(/^.*\//, '').replace(/\.md$/, '') : '') : f.id === 'lane' ? (info?.lane ?? '') : fieldText(f, fm[f.id])}
                {#if v}
                  {#if f.kind === 'status'}<span class="pill st" class:done={info?.done}>{v}</span>
                  {:else if f.kind === 'priority'}<span class="pill pr pr-{v}">{v}</span>
                  {:else if f.kind === 'list'}{#each v.split(', ') as l (l)}<span class="pill lb">{l}</span>{/each}
                  {:else if f.kind === 'person'}<span class="who"><span class="av" aria-hidden="true">{v.replace(/^@/, '').slice(0, 1).toUpperCase()}</span>{v.replace(/^@/, '')}</span>
                  {:else}<span class="val">{v.replace(/^\[([^\]]+)\]\([^)]*\)$/, '$1').replace(/^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/, (_m, a, b) => b ?? a)}</span>{/if}
                {:else}<span class="empty">{f.readonly ? '—' : 'vazio'}</span>{/if}
              {/if}
            </dd>
          </div>
        {/each}
      </dl>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="ip-body rendered lumi-prose" onclick={bodyClick}>{@html html}</div>
    </article>
  </div>
</section>

<style>
  .ip { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; background: var(--surface-0); }
  .ip-bar { display: flex; align-items: center; gap: var(--sp-2); min-height: 36px; padding: 3px 8px 3px 14px; box-sizing: border-box; border-bottom: 1px solid var(--hairline); font-size: var(--text-sm); }
  .ip-crumb { all: unset; cursor: pointer; color: var(--ink-3); }
  .ip-crumb:hover { color: var(--color-text); text-decoration: underline; }
  .ip-crumb:focus-visible { box-shadow: var(--focus-ring); border-radius: 4px; }
  .ip-sep { color: var(--ink-4, var(--ink-3)); }
  .ip-key { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--accent-ink, var(--accent)); background: var(--accent-wash); border-radius: 5px; padding: 1px 6px; }
  .ip-spacer { flex: 1; }
  .ip-scroll { flex: 1; min-height: 0; overflow: auto; padding: var(--sp-5) clamp(var(--sp-4), 3vw, var(--sp-6)) var(--sp-7); }
  .ip-page { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; }
  .ip-title { margin: 0 0 var(--sp-3); font-size: 2.05em; line-height: 1.12; font-weight: 720; letter-spacing: -0.028em; color: var(--md-heading); text-wrap: balance; }
  .props { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 0; margin: 0 0 var(--sp-5); padding: var(--sp-2) 0; border-top: 1px solid var(--hairline-soft); border-bottom: 1px solid var(--hairline-soft); transition: opacity var(--dur-1) var(--ease); }
  .props.loading { opacity: 0.5; }
  .prop { display: contents; cursor: pointer; }
  .prop dt, .prop dd { padding: 4px 8px; margin: 0; min-height: 26px; display: flex; align-items: center; transition: background var(--dur-1) var(--ease); }
  .prop dt { font-size: var(--text-xs); color: var(--ink-3); padding-right: var(--sp-4); border-radius: 6px 0 0 6px; }
  .prop dd { gap: 4px; flex-wrap: wrap; font-size: var(--text-sm); border-radius: 0 6px 6px 0; }
  .prop:hover dt, .prop:hover dd { background: var(--tint-hover); }
  .prop.cur dt, .prop.cur dd { background: var(--accent-wash); }
  .prop.cur dt { box-shadow: inset 2px 0 0 var(--accent); }
  .prop.flash dd { animation: ip-flash 700ms var(--ease) both; }
  @keyframes ip-flash { from { background: color-mix(in oklch, var(--accent) 22%, transparent); } }
  .prop input, .prop select { font: inherit; font-size: var(--text-sm); color: var(--color-text); background: var(--surface-0); border: 1px solid var(--accent-line); border-radius: var(--radius-sm); padding: 2px 6px; min-width: 14ch; }
  .empty { color: var(--ink-4, var(--ink-3)); font-style: italic; font-size: var(--text-xs); }
  .pill { font-size: var(--text-xs); padding: 1px 8px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--hairline); }
  .pill.st { background: var(--accent-wash); border-color: var(--accent-line); color: var(--accent-ink, var(--accent)); font-weight: 600; }
  .pill.st.done { background: color-mix(in oklch, var(--ok, var(--color-success)) 14%, transparent); border-color: transparent; color: var(--ok, var(--color-success)); }
  .pill.pr-p1 { color: var(--color-error); border-color: color-mix(in oklch, var(--color-error) 40%, transparent); }
  .pill.pr-p2 { color: var(--color-warning); border-color: color-mix(in oklch, var(--color-warning) 40%, transparent); }
  .who { display: inline-flex; align-items: center; gap: 6px; }
  .av { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; font-weight: 700; background: var(--accent-soft); color: var(--accent-ink, var(--accent)); }
  .val { font-variant-numeric: tabular-nums; }
  .ip-body { outline: none; }
</style>
