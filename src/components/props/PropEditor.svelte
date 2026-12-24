<script lang="ts" module>
  import type { IconId } from '../../lib/icons.ts';
  /** One suggestion of a combobox (a registry entry, a member, a note, a tag). */
  export interface PropSuggestion {
    id: string;
    label: string;
    hint?: string;
    /** A tone name (SPEC-CORES-TIPOS), never a colour. */
    tone?: string | null;
    /** A CSS colour already resolved from a tone (stage colours). */
    color?: string | null;
    icon?: IconId | string | null;
  }
</script>

<script lang="ts">
  // The typed property editor (docs/SPEC-PROPRIEDADES.md §1, §7, §9): one
  // popover anchored under the value, portalled to <body> so no panel
  // transform or overflow clips it. Text / number: an input. Date /
  // datetime: a box that reads typed dates (§8) over a month grid (hjkl).
  // Lists, tags, persons, notes, selects, statuses: a combobox with chips.
  // Keys never leak to the panel; Esc cancels, nothing is written until
  // the commit. Lazy chunk (loaded on the first edit).
  import { onMount, tick, untrack } from 'svelte';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/props.ts';
  import { fuzzyScore } from '../../lib/links.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import { toneText } from '../../lib/tones.ts';
  import { portal } from '../../lib/portal.ts';
  import { moved, startAt } from '../../lib/pick-current.ts';
  import { asList, type PropDesc } from '../../lib/props/types.ts';
  import NoteIcon from '../NoteIcon.svelte';
  import PropDate from './PropDate.svelte';

  interface Props {
    desc: PropDesc;
    label: string;
    value: unknown;
    today: string;
    anchor: HTMLElement | null;
    /** Combobox suggestions (registry, members, notes, tags, used values). */
    items?: readonly PropSuggestion[];
    /** Free values are allowed (lists, tags, text-like selects). */
    allowNew?: boolean;
    /** Validates a new free value (the add-property key box). */
    validate?: (v: string) => string | null;
    placeholder?: string;
    oncommit: (v: unknown) => void;
    oncancel: () => void;
  }
  const { desc, label, value, today, anchor, items = [], allowNew = false, validate, placeholder, oncommit, oncancel }: Props = $props();

  const kind = $derived(
    desc.type === 'date' || desc.type === 'datetime' ? 'date'
    : desc.type === 'text' || desc.type === 'number' ? 'text'
    : 'combo',
  );
  const multi = $derived(desc.type === 'list' || desc.type === 'tags' || desc.type === 'multiselect' || (!!desc.multi && (desc.type === 'person' || desc.type === 'note')));

  let box = $state<HTMLElement | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let list = $state<HTMLElement | null>(null);
  let q = $state('');
  /** The row the keyboard or the pointer chose, by its id: rows come and go. */
  let on = $state<string | null>(null);
  let chips = $state<string[]>([]);
  let error = $state('');
  let shake = $state(false);
  let pos = $state({ left: 0, top: 0, width: 300, up: false });
  const anim = motionAllowed();

  /** The value as it was opened: nothing changed here, nothing to write. */
  const opened = untrack(() => asList(value));
  const was = untrack(() => (value == null ? '' : String(Array.isArray(value) ? value.join(', ') : value)));

  onMount(() => {
    if (kind === 'text') q = was;
    if (kind === 'combo' && multi) chips = opened;
    place();
    void tick().then(() => {
      place();
      input?.focus();
      input?.select();
    });
    const away = (e: PointerEvent) => {
      if (box && !box.contains(e.target as Node) && !(anchor && anchor.contains(e.target as Node))) oncancel();
    };
    const re = () => place();
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', re);
    window.addEventListener('scroll', re, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', re);
      window.removeEventListener('scroll', re, true);
    };
  });

  /** Under the anchor (above when there is no room), inside the window. */
  function place(): void {
    const r = anchor?.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(kind === 'date' ? 300 : 320, vw - 16);
    if (!r) return void (pos = { left: (vw - width) / 2, top: vh * 0.2, width, up: false });
    const left = Math.max(8, Math.min(r.left, vw - width - 8));
    // The popover's own height once laid out (a first guess before).
    const h = box?.offsetHeight || (kind === 'date' ? 380 : 300);
    const room = vh - r.bottom - 8;
    const up = room < h && r.top - 8 > room;
    // Neither side fits: stay inside the window, over the anchor if need be.
    const top = up ? Math.max(r.top - 4, h + 8) : Math.min(r.bottom + 4, vh - h - 8);
    pos = { left, top: Math.max(8, top), width, up };
  }

  // ---- combobox -------------------------------------------------------------
  const labelOf = (id: string): PropSuggestion => items.find((x) => x.id === id) ?? { id, label: id };
  const shown = $derived.by(() => {
    const taken = new Set(chips);
    const pool = items.filter((x) => !multi || !taken.has(x.id));
    const query = q.trim();
    if (!query) {
      const i = multi ? -1 : startAt(pool, now);
      return i < 50 ? pool.slice(0, 50) : [pool[i], ...pool.slice(0, 49)];
    }
    const scored: { s: PropSuggestion; n: number }[] = [];
    for (const s of pool) {
      const n = Math.max(fuzzyScore(query, s.label) ?? -Infinity, (fuzzyScore(query, s.hint ?? '') ?? -Infinity) - 2, (fuzzyScore(query, s.id) ?? -Infinity) - 1);
      if (n > -Infinity) scored.push({ s, n });
    }
    return scored.sort((a, b) => b.n - a.n).slice(0, 50).map((x) => x.s);
  });
  const fresh = $derived.by(() => {
    const v = q.trim().replace(desc.type === 'tags' ? /^#/ : /^$/, '');
    if (!allowNew || !v) return null;
    const lower = v.toLowerCase();
    if (items.some((x) => x.id.toLowerCase() === lower || x.label.toLowerCase() === lower) || chips.includes(v)) return null;
    return v;
  });
  /** Rows: the suggestions, then "Criar …" for a free value. */
  const rows = $derived<(PropSuggestion & { create?: boolean })[]>(fresh ? [...shown, { id: fresh, label: fmt(t.create, { v: fresh }), create: true }] : shown);

  // The cursor opens on the current value, on no row without one (the
  // suggestions may come later: members, notes).
  const now = $derived(String((Array.isArray(value) ? value[0] : value) ?? ''));
  const keyOf = (r: { id: string; create?: boolean }): string => (r.create ? '\u0000' : '') + r.id;
  const at = $derived(on !== null ? rows.findIndex((r) => keyOf(r) === on) : multi || q.trim() ? 0 : startAt(rows, now));
  $effect(() => {
    if (kind === 'combo' && !multi && on === null && at >= 0) void tick().then(show);
  });
  const show = (): void => list?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  function steer(i: number): void {
    const r = rows[i];
    if (r) on = keyOf(r);
  }

  function move(d: number): void {
    if (!rows.length) return;
    steer(Math.max(0, Math.min(rows.length - 1, at + d)));
    void tick().then(show);
  }

  function bad(msg: string): void {
    error = msg;
    shake = false;
    void tick().then(() => (shake = anim));
  }

  function take(i: number): boolean {
    const r = rows[i];
    if (!r) return false;
    if (validate) {
      const e = validate(r.id);
      if (e) return bad(e), false;
    }
    if (multi) {
      if (!chips.includes(r.id)) chips = [...chips, r.id];
      q = '';
      on = null;
      return true;
    }
    // The value it has already: nothing to write.
    if (r.id === now && !(Array.isArray(value) && value.length > 1)) oncancel();
    else oncommit(r.id === '' ? null : r.id);
    return true;
  }

  /** What was added and taken out here, on the list as it is now: somebody
   *  else may have changed it since it was opened. */
  function commitList(): void {
    if (chips.join('\n') === opened.join('\n')) return oncancel();
    const live = asList(value);
    if (live.join('\n') === opened.join('\n')) return oncommit(chips);
    const kept = live.filter((x) => chips.includes(x) || !opened.includes(x));
    oncommit([...kept, ...chips.filter((x) => !opened.includes(x) && !kept.includes(x))]);
  }

  /** Nothing chosen and nothing typed: what is there stays as it is (a list
   *  under a single choice too). With no value the list stays open. */
  function takeOne(): void {
    if (on !== null || q.trim()) take(at);
    else if (at >= 0) oncancel();
  }

  function comboKey(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) return e.preventDefault(), move(1);
    if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) return e.preventDefault(), move(-1);
    if (e.key === 'Backspace' && q === '' && multi && chips.length) {
      e.preventDefault();
      chips = chips.slice(0, -1);
      return;
    }
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      if (!multi) takeOne();
      else if (q.trim()) take(at);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!multi) return takeOne();
      if (q.trim() && !take(at)) return;
      commitList();
    }
  }

  // ---- text / number ----------------------------------------------------------
  function textKey(e: KeyboardEvent): void {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const s = q.trim();
    if (s === was.trim()) return oncancel();
    if (desc.type === 'number' && s !== '') {
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n)) return bad(t.badNumber);
      return oncommit(n);
    }
    if (validate && s) {
      const err = validate(s);
      if (err) return bad(err);
    }
    oncommit(s === '' ? null : s);
  }

  function onkey(e: KeyboardEvent): void {
    // The popover owns the keyboard: nothing reaches the panel or the shell.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      oncancel();
      return;
    }
    // The date box has used it (and may have closed the editor).
    if (e.defaultPrevented) return;
    if (kind === 'combo') comboKey(e);
    else if (kind === 'text' && e.target === input) textKey(e);
  }

  const hint = $derived(kind === 'text' ? t.keysText : multi ? t.keysCombo : t.keysSingle);
  const swatch = (s: PropSuggestion): string | null => s.color ?? toneText(s.tone ?? null);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={box}
  use:portal={'body'}
  class="pe"
  class:up={pos.up}
  class:anim
  class:shake
  role="dialog"
  tabindex="-1"
  aria-label={label}
  style="left: {pos.left}px; top: {pos.top}px; width: {pos.width}px"
  onkeydown={onkey}
  onanimationend={() => (shake = false)}
  data-testid="prop-editor"
  data-type={desc.type}
>
  <div class="pe-head"><span>{label}</span><span class="pe-type">{t.types[desc.type]}</span></div>
  {#if kind === 'date'}
    <PropDate {value} {today} time={desc.type === 'datetime'} oncommit={(v) => (v === value ? oncancel() : oncommit(v))} onerror={bad} bind:input />
  {:else if kind === 'text'}
    <input bind:this={input} bind:value={q} class="pe-in" type="text" inputmode={desc.type === 'number' ? 'decimal' : undefined} aria-label={label} placeholder={placeholder ?? (desc.type === 'number' ? t.number : t.text)} autocomplete="off" spellcheck="false" oninput={() => (error = '')} />
  {:else}
    <div class="pe-field" class:multi>
      {#each chips as c (c)}
        {@const s = labelOf(c)}
        <span class="pe-chip" class:tag={desc.type === 'tags'} style={swatch(s) ? `--tone: ${swatch(s)}` : undefined} data-testid="prop-chip">
          {desc.type === 'tags' ? '#' : desc.type === 'person' ? '@' : ''}{s.label}
          <button type="button" tabindex="-1" aria-label={t.clear} onclick={() => (chips = chips.filter((x) => x !== c))}>×</button>
        </span>
      {/each}
      <input bind:this={input} bind:value={q} class="pe-in bare" type="text" role="combobox" aria-expanded="true" aria-controls="pe-list" aria-autocomplete="list" aria-label={label} placeholder={placeholder ?? t.filter} autocomplete="off" spellcheck="false" oninput={() => ((on = null), (error = ''))} />
    </div>
    <div class="pe-list" id="pe-list" bind:this={list} role="listbox" aria-multiselectable={multi}>
      {#each rows as r, i (r.create ? '\u0000' + r.id : r.id)}
        <button type="button" role="option" class="pe-opt" class:sel={i === at} class:create={r.create} aria-selected={i === at} tabindex="-1" onpointermove={(e) => moved(e) && steer(i)} onclick={() => { if (take(i) && multi) input?.focus(); }}>
          {#if r.icon}<NoteIcon kind={r.icon} size={13} tone={r.tone ?? null} />{:else if swatch(r)}<span class="pe-dot" style="--tone: {swatch(r)}" aria-hidden="true"></span>{/if}
          <span class="pe-l">{desc.type === 'tags' && !r.create ? '#' : desc.type === 'person' && !r.create && r.id ? '@' : ''}{r.label}</span>
          {#if r.hint}<span class="pe-h">{r.hint}</span>{/if}
          {#if !multi && r.id !== '' && r.id === now}<span class="pe-cur" aria-hidden="true">●</span>{/if}
        </button>
      {:else}
        <p class="pe-empty">{t.noMatch}</p>
      {/each}
    </div>
  {/if}
  {#if error}<p class="pe-err" role="alert">{error}</p>{/if}
  {#if kind !== 'date'}<p class="pe-keys">{hint}</p>{/if}
</div>

<style>
  .pe {
    position: fixed; z-index: 1200; box-sizing: border-box; display: flex; flex-direction: column; gap: 6px;
    max-height: min(380px, 70vh); padding: 8px;
    background: var(--glass-bg-strong, var(--surface-1)); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline); border-radius: var(--radius-lg, 10px); box-shadow: var(--elev-4, 0 12px 32px rgb(0 0 0 / 0.28));
    font-size: var(--text-sm); color: var(--ink-1, var(--color-text)); transform-origin: top left;
  }
  .pe.up { transform: translateY(-100%); transform-origin: bottom left; }
  /* Opens on bouncy from its anchor (DESIGN-LANGUAGE §6.1: an overlay by user command). */
  .pe.anim { animation: pe-in var(--spring-bouncy-ms, 510ms) var(--spring-bouncy, ease-out) both; }
  .pe.anim.up { animation-name: pe-in-up; }
  @keyframes pe-in { from { opacity: 0; transform: scale(0.96) translateY(-4px); } 30% { opacity: 1; } }
  @keyframes pe-in-up { from { opacity: 0; transform: translateY(-100%) scale(0.96) translateY(4px); } 30% { opacity: 1; } }
  .pe.shake, .pe.shake.anim, .pe.shake.anim.up { animation: pe-shake 360ms var(--ease, ease-out) both; }
  @keyframes pe-shake { 15% { translate: -5px 0; } 35% { translate: 4px 0; } 55% { translate: -2.5px 0; } 75% { translate: 1px 0; } }
  @media (prefers-reduced-motion: reduce) { .pe.anim, .pe.shake { animation: none; } }
  .pe-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 0 4px; font-size: 11.5px; color: var(--ink-3); }
  .pe-type { font-size: 11px; }
  .pe-in { all: unset; box-sizing: border-box; width: 100%; padding: 6px 8px; border-radius: var(--radius, 6px); background: var(--surface-2); font-size: var(--text-sm); color: var(--ink-1, var(--color-text)); }
  .pe-in:focus-visible { box-shadow: var(--focus-ring); }
  .pe-in.bare { flex: 1; min-width: 8ch; width: auto; padding: 3px 2px; background: none; box-shadow: none; }
  .pe-field { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px 6px; border-radius: var(--radius, 6px); background: var(--surface-2); }
  .pe-field:focus-within { box-shadow: var(--focus-ring); }
  .pe-chip { --tone: var(--ink-3); display: inline-flex; align-items: center; gap: 2px; padding: 1px 2px 1px 7px; border-radius: 999px; font-size: 12px; color: var(--ink-1, var(--color-text)); background: color-mix(in oklch, var(--tone) 16%, transparent); }
  .pe-chip.tag { color: var(--tone); }
  .pe-chip button { all: unset; cursor: pointer; width: 16px; text-align: center; border-radius: 999px; color: var(--ink-3); }
  .pe-chip button:hover { color: var(--ink-1, var(--color-text)); }
  .pe-list { overflow-y: auto; min-height: 0; display: flex; flex-direction: column; }
  .pe-opt { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 4px 8px; border-radius: var(--radius, 6px); }
  .pe-opt.sel { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .pe-opt.create .pe-l { color: var(--accent-ink, var(--accent)); }
  .pe-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--tone); flex: none; }
  .pe-l { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pe-h { color: var(--ink-3); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 45%; }
  .pe-cur { color: var(--accent); font-size: 8px; }
  .pe-empty { margin: 4px 8px; color: var(--ink-3); }
  .pe-err { margin: 0 4px; color: var(--color-warning); font-size: 12px; }
  .pe-keys { margin: 0 4px; color: var(--ink-3); font-size: 11px; font-family: var(--font-mono); }
</style>
