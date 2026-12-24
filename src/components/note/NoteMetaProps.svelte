<script lang="ts">
  // A plain note's properties (docs/SPEC-QUADRO-VIVO.md §11.1,
  // SPEC-PROPRIEDADES §7): the quiet line under the title and, with
  // `Space v p` (or a click on the line), the grid in its place: only the set
  // rows, then `+ propriedade`. Notes that are issues have their own (the
  // issue view); this is the reader's and Live's. Open / closed is the
  // device's `note` context (lib/props/placement). Every edit is ONE
  // `note.meta.set` through the executor, with the "Desfazer" toast.
  import { onMount, tick } from 'svelte';
  import PropLine, { gridIn } from './PropLine.svelte';
  import { compose } from '../../lib/notaline.ts';
  import { asList, noteRef, propResolve, type PropDesc } from '../../lib/props/types.ts';
  import { planPropRemove, planPropWrite, type PropWrite } from '../../lib/props/write.ts';
  import { META_KEYS, userPropKey } from '../../lib/ops/meta.ts';
  import { bookMembers, propSchema } from '../../lib/props/sources.ts';
  import { noteProps } from '../../lib/props/placement.svelte.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { wallNow } from '../../lib/book-time.ts';
  import { offerUndo } from '../../lib/headless-undo.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { ops } from '../../lib/api.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import tn from '../../lib/i18n/catalog/quiet.ts';
  import tpr from '../../lib/i18n/catalog/props.ts';
  import type { PropSuggestion } from '../props/PropEditor.svelte';
  import { heldOnce } from '../../lib/held-key.ts';

  interface Props {
    vaultID: string;
    noteID: string;
    frontmatter: Record<string, unknown> | null | undefined;
    readOnly: boolean;
    /** The book's note paths (the `note` editor's choices). */
    notePaths?: readonly string[];
    /** After a write (the host reloads the note). */
    onchanged?: () => void;
  }
  const { vaultID, noteID, frontmatter, readOnly, notePaths = [], onchanged }: Props = $props();

  interface Field {
    id: string;
    label: string;
    desc: PropDesc;
    value: unknown;
    empty: boolean;
    builtin: boolean;
  }
  const isEmpty = (v: unknown): boolean => v == null || v === '' || (Array.isArray(v) && v.length === 0);
  let schema = $state<Record<string, unknown>>({});
  const fm = $derived(frontmatter ?? {});
  const fields = $derived.by((): Field[] => {
    const out: Field[] = [];
    for (const k of Object.keys(fm)) {
      const desc = propResolve(k, fm[k], { schema, notes: notePaths });
      if (desc.type === 'hidden' || isEmpty(fm[k])) continue;
      out.push({ id: k, label: k, desc, value: fm[k], empty: false, builtin: false });
    }
    return out;
  });
  const today = $derived(wallNow(taskStatuses.zone(vaultID)).slice(0, 10));
  const pline = $derived(compose({ today, closed: false, props: fields.map((f) => ({ key: f.id, type: f.desc.type, value: f.value })), tasks: { total: 0, done: 0, late: 0 } }));
  const lineKeys = $derived(fields.map((f) => ({ key: f.id, label: f.label })));
  const open = $derived(noteProps.isOpen('note'));

  let root = $state<HTMLElement | null>(null);
  let gridEl = $state<HTMLElement | null>(null);
  let cur = $state(0);
  let back: HTMLElement | null = null;

  /** `Space v p`: open / close the grid; opening takes the keyboard. */
  export function toggle(): void {
    if (open) return close();
    back = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    noteProps.setOpen('note', true);
    cur = 0;
    void tick().then(() => gridEl?.focus({ preventScroll: true }));
  }
  function close(): void {
    noteProps.setOpen('note', false);
    editing = null;
    if (back?.isConnected) back.focus({ preventScroll: true });
    back = null;
  }
  function openGrid(key: string | null): void {
    if (!open) toggle();
    const i = key ? fields.findIndex((f) => f.id === key) : -1;
    if (i >= 0) {
      cur = i;
      void tick().then(() => start(i));
    }
  }

  // ---- editing (SPEC-PROPRIEDADES §4, §9) ----------------------------------------
  let Editor = $state<typeof import('../props/PropEditor.svelte').default | null>(null);
  let editing = $state<{ id: string; anchor: HTMLElement | null; adding?: boolean; fresh?: boolean } | null>(null);
  let members = $state<{ username: string; name: string }[]>([]);
  let bookTags = $state<string[]>([]);
  let bookKeys = $state<string[]>([]);

  async function openEditor(e: NonNullable<typeof editing>): Promise<void> {
    if (!Editor) Editor = (await import('../props/PropEditor.svelte')).default;
    if (!members.length) void bookMembers(vaultID).then((m) => (members = m));
    void import('../../lib/suggest/source.ts').then((m) => {
      bookTags = m.indexedTags(vaultID).map((x) => x.name);
      bookKeys = m.indexedKeys(vaultID).map((x) => x.name);
    });
    editing = e;
  }
  const anchorOf = (id: string): HTMLElement | null => root?.querySelector<HTMLElement>(`[data-prow-id="${CSS.escape(id)}"] .pv, [data-prow-id="${CSS.escape(id)}"]`) ?? null;
  function start(i: number, anchor?: HTMLElement | null): void {
    if (readOnly) return void toasts.push(tn.props.readOnly, 'warn');
    const f = fields[i];
    if (!f) return;
    cur = i;
    if (f.desc.readonly) return void toasts.push(fmt(tpr.readOnly, { field: f.label }), 'info');
    if (f.desc.type === 'checkbox') return commit(f, f.value !== true);
    void openEditor({ id: f.id, anchor: anchor ?? anchorOf(f.id) });
  }
  function addProp(anchor?: HTMLElement | null): void {
    if (readOnly) return void toasts.push(tn.props.readOnly, 'warn');
    void openEditor({ id: '\u0000add', adding: true, anchor: anchor ?? anchorOf('prop-add') });
  }
  function validateKey(k: string): string | null {
    const key = k.trim();
    if (!(META_KEYS.has(key) || userPropKey(key)) || propResolve(key, null, {}).type === 'hidden') return tpr.badKey;
    if (Object.prototype.hasOwnProperty.call(fm, key) && !isEmpty(fm[key])) return fmt(tpr.exists, { key });
    return null;
  }
  function refocus(): void {
    gridEl?.focus({ preventScroll: true });
  }
  function cancelEdit(): void {
    editing = null;
    void tick().then(refocus);
  }
  async function run(w: PropWrite, label: string): Promise<void> {
    if (w.kind !== 'note.meta.set') return;
    try {
      const r = await ops(vaultID, [{ op: 'note.meta.set', note: noteID, args: w.args }]);
      const res = r.results[0];
      if (!res?.ok) return void toasts.push(tn.props.failed, 'warn');
      offerUndo(vaultID, r.changeset_id, label, onchanged);
      onchanged?.();
    } catch {
      toasts.push(tn.props.failed, 'warn');
    }
  }
  function commit(f: Field, raw: unknown): void {
    editing = null;
    const w = planPropWrite(f, raw);
    void run(w, fmt(tpr.updated, { field: f.label })).then(refocus);
  }
  function remove(i: number): void {
    const f = fields[i];
    if (!f) return;
    if (readOnly) return void toasts.push(tn.props.readOnly, 'warn');
    const w = planPropRemove(f);
    if (w.kind === 'read-only') return void toasts.push(fmt(tpr.readOnly, { field: f.label }), 'info');
    void run(w, fmt(tpr.removed, { field: f.label }));
  }

  const edField = $derived.by((): Field | null => {
    const e = editing;
    if (!e || e.adding) return null;
    return fields.find((x) => x.id === e.id) ?? (e.fresh ? { id: e.id, label: e.id, desc: propResolve(e.id, undefined, { schema, notes: notePaths }), value: null, empty: true, builtin: false } : null);
  });
  const edDesc = $derived<PropDesc | null>(editing?.adding ? { type: 'select', source: 'default' } : (edField?.desc ?? null));
  const edValue = $derived.by((): unknown => {
    const f = edField;
    if (!f) return null;
    if (f.desc.type === 'person') {
      const l = asList(f.value).map((x) => x.replace(/^@/, ''));
      return f.desc.multi ? l : (l[0] ?? null);
    }
    if (f.desc.type === 'note') {
      const l = asList(f.value).map((x) => noteRef(x, notePaths) ?? x);
      return f.desc.multi ? l : (l[0] ?? null);
    }
    return f.value;
  });
  const edItems = $derived.by((): PropSuggestion[] => {
    const e = editing;
    if (!e) return [];
    if (e.adding) {
      const keys = new Set<string>();
      for (const k of [...Object.keys(schema), ...bookKeys]) if (!validateKey(k)) keys.add(k);
      return [...keys].map((k) => ({ id: k, label: k, hint: tpr.types[propResolve(k, undefined, { schema }).type] }));
    }
    const f = edField;
    if (!f) return [];
    const cur = asList(edValue);
    switch (f.desc.type) {
      case 'tags':
        return [...new Set([...bookTags, ...cur])].map((x) => ({ id: x, label: x }));
      case 'person': {
        const out: PropSuggestion[] = members.map((m) => ({ id: m.username, label: m.username, hint: m.name !== m.username ? m.name : undefined }));
        for (const c of cur) if (!out.some((x) => x.id === c)) out.push({ id: c, label: c });
        return out;
      }
      case 'note':
        return notePaths.filter((n) => /\.md$/i.test(n)).map((n) => ({ id: n, label: (n.split('/').pop() ?? n).replace(/\.md$/i, ''), hint: n.includes('/') ? n.slice(0, n.lastIndexOf('/')) : undefined }));
      case 'select':
      case 'multiselect':
      case 'list': {
        const opts = (f.desc.options ?? []).filter((o) => !o.startsWith('registry:'));
        return [...new Set([...opts, ...cur])].map((o) => ({ id: o, label: o }));
      }
    }
    return [];
  });
  const edAllowNew = $derived.by((): boolean => {
    if (editing?.adding) return true;
    const d = edField?.desc;
    if (!d || d.type === 'note') return false;
    return !((d.type === 'select' || d.type === 'multiselect') && d.options?.length);
  });
  function onEditorCommit(v: unknown): void {
    const e = editing;
    if (!e) return;
    if (e.adding) {
      const k = String(v ?? '').trim();
      if (!k) return cancelEdit();
      editing = { id: k, anchor: e.anchor, fresh: !fields.some((f) => f.id === k) };
      return;
    }
    const f = edField;
    if (f) commit(f, v);
    else cancelEdit();
  }

  // ---- the grid's keys (SPEC-PROPRIEDADES §9) --------------------------------------
  let pendingD = false;
  function onkeydown(e: KeyboardEvent): void {
    if (editing || e.metaKey || e.ctrlKey || e.altKey || heldOnce(e)) return;
    const k = e.key;
    let used = true;
    if (k === 'j' || k === 'ArrowDown') cur = Math.min(fields.length - 1, cur + 1);
    else if (k === 'k' || k === 'ArrowUp') cur = Math.max(0, cur - 1);
    else if (k === 'Enter' || k === 'e') start(cur);
    else if (k === 'a') addProp();
    else if (k === 'd') {
      if (pendingD) remove(cur);
      pendingD = !pendingD;
      return void e.preventDefault();
    } else if (k === 'Escape') close();
    else used = false;
    pendingD = false;
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  $effect(() => {
    if (cur > fields.length - 1) cur = Math.max(0, fields.length - 1);
  });

  const show = (f: Field): string => {
    if (f.desc.type === 'checkbox') return f.value === true ? '✓' : '—';
    if (f.desc.type === 'person') return asList(f.value).map((x) => '@' + x.replace(/^@/, '')).join(', ');
    if (f.desc.type === 'tags') return asList(f.value).map((x) => '#' + x.replace(/^#/, '')).join(' ');
    if (Array.isArray(f.value)) return asList(f.value).join(', ');
    return typeof f.value === 'object' ? JSON.stringify(f.value) : String(f.value);
  };
  const statusOf = (id: string) => ({ name: id, color: 'var(--ink-3)' });

  onMount(() => {
    void propSchema(vaultID).then((x) => (schema = x));
    const on = () => toggle();
    root?.addEventListener('lumi:props', on);
    return () => root?.removeEventListener('lumi:props', on);
  });
</script>

{#if fields.length || open}
  <div class="nmp" bind:this={root} data-noteprops data-testid="note-props">
    {#if open}
      <div class="nmp-grid" bind:this={gridEl} use:gridIn tabindex="-1" role="listbox" aria-label={tn.props.line} {onkeydown} data-testid="prop-grid">
        {#each fields as f, i (f.id)}
          <div class="pr" class:cur={i === cur} class:ro={f.desc.readonly || readOnly} role="option" aria-selected={i === cur} data-prow-id={f.id} data-type={f.desc.type} data-testid="note-prop">
            <span class="pl" title={`${f.label} · ${tpr.types[f.desc.type] ?? f.desc.type}`}>{f.label}</span>
            <button type="button" class="pv" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={(e) => start(i, e.currentTarget)}>{show(f)}</button>
          </div>
        {/each}
        <div class="nmp-foot">
          {#if !readOnly}<button type="button" class="pr-add" data-prow-id="prop-add" onmousedown={(e) => e.preventDefault()} onclick={(e) => addProp(e.currentTarget)} data-testid="prop-add">{tn.props.add}</button>{/if}
          <button type="button" class="pr-add" onmousedown={(e) => e.preventDefault()} onclick={close} title={tn.props.close}>×</button>
        </div>
      </div>
    {:else}
      <PropLine line={pline} {today} status={statusOf} keys={lineKeys} onopen={openGrid} />
    {/if}
  </div>
{/if}

{#if editing && Editor && edDesc}
  {@const E = Editor}
  {#key editing}
    <!-- Its kind can change meanwhile (one person becomes two): opened again. -->
    {#key edDesc.type + (edDesc.multi ? '+' : '')}
      <E desc={edDesc} label={editing.adding ? tpr.addKey : (edField?.label ?? editing.id)} value={editing.adding ? null : edValue} {today} anchor={editing.anchor} items={edItems} allowNew={edAllowNew} validate={editing.adding ? validateKey : undefined} placeholder={editing.adding ? tpr.addHint : undefined} oncommit={onEditorCommit} oncancel={cancelEdit} />
    {/key}
  {/key}
{/if}

<style>
  .nmp { margin: 2px 0 14px; }
  .nmp-grid { display: grid; gap: 0; outline: none; }
  .pr { display: grid; grid-template-columns: 9ch minmax(0, 1fr); align-items: baseline; gap: 8px; min-height: 28px; padding: 3px 6px; margin: 0 -6px; box-sizing: border-box; border-radius: 6px; font-size: 13px; color: var(--ink-1, var(--color-text)); }
  .pl { font-size: 12px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pv { all: unset; cursor: pointer; justify-self: start; line-height: 1.45; min-width: 0; max-width: 100%; overflow-wrap: anywhere; border-radius: 5px; padding: 0 3px; margin: 0 -3px; }
  .pr:not(.ro) .pv:hover { background: var(--surface-2); }
  .pr.ro .pv { cursor: default; }
  .nmp-grid:focus-within .pr.cur { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .nmp-foot { display: flex; gap: 8px; align-items: center; }
  .pr-add { all: unset; cursor: pointer; font-size: 12px; color: var(--ink-3); padding: 3px 6px; margin: 0 -6px; border-radius: 6px; }
  .pr-add:hover, .pr-add:focus-visible { color: var(--ink-2); background: var(--tint-hover); }
  .nmp :global(.pl-line) { --pl-pad: 0px; }
</style>
