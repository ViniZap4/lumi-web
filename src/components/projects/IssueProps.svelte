<script lang="ts">
  // An issue's properties (projects v2 §2): status, responsável, estimativa,
  // prioridade, prazo, início, alvo, rótulos, épico, marco, sprint and lane
  // (from its card). Every edit is ONE `issue.set` (one changeset, Desfazer;
  // a status edit also moves the card). Shared by the issue note view and
  // the card detail panel of project boards. The host feeds keys through
  // `key(e)` (j/k field, e/⏎ edit, ⏎ commits, Esc cancels).
  import { onMount, tick, untrack } from 'svelte';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { loadNote } from '../../lib/note-content.ts';
  import { ISSUE_FIELDS, fieldText, parseFieldInput, projectOfIssue, type IssueFieldDef } from '../../lib/projects/issue-fields.ts';
  import { setIssueField } from '../../lib/projects/issue-ops.ts';
  import { saving } from '../../lib/unsaved.ts';
  import { listIssues, type Issue } from '../../lib/projects/api.ts';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  // A cross-book pane's views resolve in that pane's book (SPEC-PARTE2 §3.1).
  const paneNotes = usePaneNotes();

  interface Props {
    vaultID: string;
    noteID: string;
    notePath: string;
    readOnly?: boolean;
    /** The issue's frontmatter (bindable: the host shows its title). */
    fm?: Record<string, unknown>;
    /** The issue's body (bindable: the card panel shows it). */
    body?: string;
    compact?: boolean;
    onchanged?: () => void;
  }
  let { vaultID, noteID, notePath, readOnly = false, fm = $bindable({}), body = $bindable(''), compact = false, onchanged }: Props = $props();

  let loaded = $state(false);
  let info = $state<Issue | null>(null);
  let statuses = $state<string[]>([]);
  const meta = $derived(paneNotes().find((n) => n.id === noteID) ?? null);
  const project = $derived(projectOfIssue(notePath, paneNotes()));

  async function reload(): Promise<void> {
    try {
      const r = await loadNote(vaultID, noteID);
      fm = (r.content.frontmatter as Record<string, unknown> | null) ?? {};
      body = r.content.body ?? '';
    } catch {
      /* offline */
    }
    loaded = true;
    if (project) {
      try {
        const all = await listIssues(vaultID, project);
        info = all.find((i) => i.path === notePath) ?? null;
        statuses = [...new Set(all.map((i) => i.status).filter((s): s is string => !!s))];
      } catch {
        /* offline: the header still shows the frontmatter */
      }
    }
  }
  onMount(() => void reload());
  let seenAt = untrack(() => meta?.updated_at);
  $effect(() => {
    const at = meta?.updated_at;
    if (at && at !== seenAt) {
      seenAt = at;
      void reload();
    }
  });

  let cur = $state(0);
  let editing = $state<{ f: IssueFieldDef; draft: string } | null>(null);
  let box = $state<HTMLElement | null>(null);
  let input = $state<HTMLInputElement | HTMLSelectElement | null>(null);
  let flashField = $state<string | null>(null);

  export function isEditing(): boolean {
    return !!editing;
  }

  function refocus(): void {
    (box?.closest<HTMLElement>('[tabindex]') ?? box)?.focus({ preventScroll: true });
  }
  function startEdit(i: number): void {
    if (readOnly) return void toasts.push(tp.issue.readOnly, 'warn');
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
    if (e.f.id === 'lane' || JSON.stringify(parsed.value ?? null) === JSON.stringify(fm[e.f.id] ?? null)) return refocus();
    fm = { ...fm, [e.f.id]: parsed.value ?? undefined };
    flashField = e.f.id;
    setTimeout(() => (flashField = null), 700);
    const r = await saving(setIssueField(vaultID, notePath, e.f.id, parsed.value, () => void reload()), (w) => w.ok);
    if (!r.ok) {
      toasts.push(r.error, 'warn');
      void reload();
    } else onchanged?.();
    refocus();
  }
  function onEditKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      editing = null;
      refocus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void commit();
    }
  }

  /** The host's keys: true when handled. `n` = a count. */
  export function key(e: KeyboardEvent, n = 1): boolean {
    if (editing || e.metaKey || e.ctrlKey || e.altKey) return false;
    switch (e.key) {
      case 'j': case 'ArrowDown': cur = Math.min(ISSUE_FIELDS.length - 1, cur + n); return true;
      case 'k': case 'ArrowUp': cur = Math.max(0, cur - n); return true;
      case 'e': case 'Enter': startEdit(cur); return true;
      default: return false;
    }
  }
</script>

<dl class="props" class:compact bind:this={box} class:loading={!loaded} data-testid="issue-props">
  {#each ISSUE_FIELDS as f, i (f.id)}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="prop" class:cur={i === cur} class:flash={flashField === f.id} role="presentation" onclick={() => { cur = i; startEdit(i); }}>
      <dt>{f.label}</dt>
      <dd>
        {#if editing && editing.f.id === f.id}
          {#if f.kind === 'status'}
            <input bind:this={input} bind:value={editing.draft} onkeydown={onEditKey} onblur={() => void commit()} list="ip-statuses-{noteID}" aria-label={f.label} />
            <datalist id="ip-statuses-{noteID}">{#each statuses as s (s)}<option value={s}></option>{/each}</datalist>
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
          {:else}<span class="empty">{f.readonly ? '—' : tp.issue.empty}</span>{/if}
        {/if}
      </dd>
    </div>
  {/each}
</dl>

<style>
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
  .props.compact { margin: 0; }
</style>
