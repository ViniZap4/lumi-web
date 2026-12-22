<script lang="ts">
  // Command palette (space / ⌘K; space ; = command mode): fuzzy over commands and, unless
  // opened in command mode (`:`), the notes of the book. ↑/↓ or ⌃n/⌃p
  // move, ⏎ runs, Esc closes. The list is capped so a 10k-note book
  // stays instant.
  import { onMount, tick } from 'svelte';
  import { loadSettingsPalette } from '../lib/settings/palette-hook.svelte.ts';
  import { fuzzyScore, linkCandidates } from '../lib/links.ts';
  import type { NoteSummary } from '../lib/types.ts';
  import { keyAgain, leaderCommand, type PaletteCommand } from '../lib/palette.ts';
  import { keyLabel } from '../lib/platform.ts';
  import t from '../lib/i18n/catalog/palette.ts';
  import { kinds } from '../lib/kind-index.svelte.ts';
  import { noteIconKind, disambiguateTitles } from '../lib/note-icons.ts';
  import type { NoteViewKind } from '../lib/note-kind.ts';
  import NoteIcon from './NoteIcon.svelte';
  import { springIn, cascade } from '../lib/motion.ts';
  import { slab } from '../lib/motion-actions.ts';

  interface Props {
    commands: readonly PaletteCommand[];
    notes?: readonly NoteSummary[];
    /** `:` mode: commands only. */
    commandMode?: boolean;
    onnote?: (id: string) => void;
    /** A folder result was picked: the explorer at that folder. */
    onfolder?: (path: string) => void;
    /** `:` mode: run the typed line as an ex command (`vsplit plan`).
     *  true = handled (the palette closes). */
    onex?: (line: string) => boolean;
    /** `Space ;`: a `;` typed first into the search turns the palette
     *  into lumi's command line (`:` is vim only, owner 2026-12-01). */
    oncommandmode?: () => void;
    /** Leader keys already typed (the editor's `Space n`). */
    initialQuery?: string;
    /** Arrows and Enter pressed while its chunk loaded (lib/palette.ts typedAhead). */
    initialKeys?: readonly string[];
    /** The Space leader opened it: a one-letter leader key (`u`, `b`) typed
     *  first runs its command (SPEC-KEYMAP §4.15, §4.16); else it is a search. */
    fromLeader?: boolean;
    onclose: () => void;
  }
  const { commands, notes = [], commandMode = false, onnote, onfolder, onex, oncommandmode, initialQuery = '', initialKeys = [], fromLeader = false, onclose }: Props = $props();
  // svelte-ignore state_referenced_locally
  let fresh = fromLeader && initialQuery === '';

  function onInput(): void {
    const first = fresh;
    fresh = false;
    waiting = []; // text that came another way (paste): not what Enter was for
    if (commandMode) return;
    if (query === ';' && oncommandmode) {
      query = '';
      oncommandmode();
      return;
    }
    // `Space n k` and the rest of the leader tree (SPEC-KEYMAP §3.1).
    const hit = leaderCommand(commands, query, first);
    if (hit) {
      onclose();
      hit.run();
    }
  }

  type Item =
    | { kind: 'cmd'; key: string; title: string; detail?: string; cmd: PaletteCommand }
    | { kind: 'note'; key: string; title: string; detail: string; id: string; icon: string; tone?: string; dash?: boolean }
    | { kind: 'folder'; key: string; title: string; detail: string; path: string; icon: string; tone?: string };

  // Every folder of the book (from note paths), for folder results.
  const folderPaths = $derived.by(() => {
    if (!onfolder || commandMode) return [] as string[];
    const out = new Set<string>();
    for (const n of notes) {
      const segs = (n.path ?? '').split('/');
      for (let i = 1; i < segs.length; i++) out.add(segs.slice(0, i).join('/'));
    }
    return [...out];
  });

  // svelte-ignore state_referenced_locally
  let query = $state(initialQuery);
  let cursor = $state(0);
  let inputEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLElement | null>(null);

  const items: Item[] = $derived.by(() => {
    const q = query.trim();
    const cmds = commands
      .map((c) => ({ c, s: fuzzyScore(q, c.title + ' ' + (c.group ?? '')) }))
      .filter((x) => x.s != null)
      .sort((a, b) => (q ? b.s! - a.s! : 0))
      .map((x): Item => ({ kind: 'cmd', key: 'c:' + x.c.id, title: x.c.title, detail: x.c.keys, cmd: x.c }));
    if (commandMode) return cmds;
    const byId = new Map(notes.map((n) => [n.id, n]));
    const found = q ? linkCandidates(notes, q, { limit: 30 }) : [];
    const icons = found.map((c) => noteIconKind(byId.get(c.id)));
    // "test · canvas" when a canvas and a note share the title.
    const titles = disambiguateTitles(found.map((c, i) => ({ name: c.title, kind: icons[i] })));
    void kinds.rev;
    const ns = found.map((c, i): Item => {
      const n = byId.get(c.id);
      const ks = kinds.noteStyle(n?.vault_id, n);
      return { kind: 'note', key: 'n:' + c.id, title: titles[i], detail: c.folder || '/', id: c.id, icon: ks.icon, tone: ks.tone, dash: !!ks.unregistered };
    });
    // Folders (SPEC-CORES-TIPOS §7.5: their style on the icon), up to 5, first.
    const vid = notes[0]?.vault_id;
    const fs = q.length > 1
      ? folderPaths
          .map((p) => ({ p, s: fuzzyScore(q, p.slice(p.lastIndexOf('/') + 1)) }))
          .filter((x) => x.s != null)
          .sort((a, b) => b.s! - a.s! || a.p.length - b.p.length)
          .slice(0, 5)
          .map((x): Item => {
            const st = kinds.styleOf(vid, x.p, true);
            const slash = x.p.lastIndexOf('/');
            return { kind: 'folder', key: 'd:' + x.p, title: x.p.slice(slash + 1) + '/', detail: slash > 0 ? x.p.slice(0, slash) : '/', path: x.p, icon: st.icon, tone: st.tone };
          })
      : [];
    // Notes first when the query looks like a search, commands first otherwise.
    return (ns.length || fs.length) && q.length > 1 ? [...fs, ...ns.slice(0, 20), ...cmds.slice(0, 8)] : [...cmds, ...ns];
  });

  $effect(() => {
    void query;
    cursor = 0;
  });

  // The selection is a lit slab that springs between rows (glide +
  // stretch with speed, lib/motion-actions.ts slab).
  let slabY = $state(0);
  let slabH = $state(34);
  $effect(() => {
    void items;
    const el = listEl?.querySelector<HTMLElement>(`[data-i="${cursor}"]`);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    if (el) {
      slabY = el.offsetTop;
      slabH = el.offsetHeight || 34;
    }
  });

  // Results ripple in when the query changes (first 10, ≤ 180 ms).
  let lastQ: string | null = null;
  $effect(() => {
    const q = query;
    void items;
    if (q === lastQ) return;
    const first = lastQ === null;
    lastQ = q;
    void tick().then(() => {
      if (listEl) cascade(listEl.querySelectorAll('.item'), first ? { y: 10, opacity: 0 } : { x: -6, opacity: 0.2 }, { step: 18, max: 180, limit: 10, spring: 'glide', delay: first ? 60 : 0 });
    });
  });

  let sheetEl = $state<HTMLElement | null>(null);
  /** `initialKeys` not pressed yet. */
  // svelte-ignore state_referenced_locally
  let waiting: readonly string[] = initialKeys;
  const SETTINGS_MS = 3000;
  function pressWaiting(enter = true): void {
    const keys = waiting;
    waiting = [];
    for (const [i, key] of keys.entries()) {
      // `;` then Enter: the empty command line has nothing to run.
      if (key === 'Enter' && (!enter || (!i && !query.trim()))) return;
      inputEl?.dispatchEvent(keyAgain(key));
    }
  }
  onMount(() => {
    const settings = loadSettingsPalette();
    // Opens with a spring from just above (bouncy: overshoots, settles).
    springIn(sheetEl, { scale: 0.9, y: -18, opacity: 0 }, { spring: 'bouncy', origin: '50% 0' });
    void tick().then(() => {
      inputEl?.focus();
      if (commandMode || !waiting.includes('Enter')) return pressWaiting();
      // Enter runs a row: the one of the whole list, settings included. When
      // they take too long nothing runs by itself, and the keys are free.
      const late = setTimeout(() => pressWaiting(false), SETTINGS_MS);
      void settings.then(tick).then(() => {
        clearTimeout(late);
        pressWaiting();
      });
    });
  });

  // A pointer that merely rests while the list scrolls under it must
  // not steal the keyboard cursor: only real movement selects.
  let lastPointer = '';
  function hover(i: number, e: MouseEvent): void {
    const p = `${e.clientX},${e.clientY}`;
    if (p === lastPointer) return;
    lastPointer = p;
    cursor = i;
  }

  function run(i: number): void {
    const it = items[i];
    if (!it) return;
    onclose();
    if (it.kind === 'cmd') it.cmd.run();
    else if (it.kind === 'folder') onfolder?.(it.path);
    else onnote?.(it.id);
  }

  function onKey(e: KeyboardEvent): void {
    const n = items.length;
    if (e.key !== 'Escape' && waiting.includes('Enter')) {
      // After that Enter there is nothing to add.
      if (!e.ctrlKey && !e.metaKey) e.preventDefault();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onclose();
    } else if (e.key === 'ArrowDown' || (e.ctrlKey && (e.key === 'n' || e.key === 'j'))) {
      e.preventDefault();
      if (n) cursor = (cursor + 1) % n;
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'p' || e.key === 'k'))) {
      e.preventDefault();
      if (n) cursor = (cursor - 1 + n) % n;
    } else if (e.key === 'Tab') {
      // Tab / ⇧Tab walk the results (focus stays in the input).
      e.preventDefault();
      if (n) cursor = (cursor + (e.shiftKey ? -1 : 1) + n) % n;
    } else if (e.ctrlKey && (e.key === 'd' || e.key === 'u')) {
      e.preventDefault();
      if (n) cursor = Math.max(0, Math.min(n - 1, cursor + (e.key === 'd' ? 5 : -5)));
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      if (n) cursor = Math.max(0, Math.min(n - 1, cursor + (e.key === 'PageDown' ? 8 : -8)));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.repeat) return e.stopPropagation(); // held down since before
      if (commandMode && onex && query.trim()) {
        const line = query;
        onclose();
        if (onex(line)) return;
      }
      run(cursor);
    } else if (e.key === 'Backspace' && commandMode && query === '') {
      e.preventDefault();
      onclose();
    }
    e.stopPropagation();
  }
</script>

<div class="ui-scrim" role="presentation" onclick={onclose}>
  <div
    class="ui-sheet palette"
    bind:this={sheetEl}
    role="dialog"
    aria-modal="true"
    aria-label={t.aria}
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={onKey}
    data-testid="palette"
  >
    <div class="input-row">
      <span class="prompt" aria-hidden="true">{commandMode ? ':' : '›'}</span>
      <input
        bind:this={inputEl}
        class="input"
        type="text"
        placeholder={commandMode ? t.commandPlaceholder : t.search}
        aria-label={commandMode ? t.command : t.search}
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={items[cursor] ? `pal-${cursor}` : undefined}
        bind:value={query}
        oninput={onInput}
        autocomplete="off"
        spellcheck="false"
      />
    </div>
    <ul class="list" id="palette-list" role="listbox" bind:this={listEl}>
      {#if items.length}<li class="sel-slab" role="presentation" aria-hidden="true" use:slab={slabY} style="height: {slabH}px"></li>{/if}
      {#each items as it, i (it.key)}
        {#if i === 0 || items[i - 1].kind !== it.kind}
          <li class="ui-eyebrow sep" role="presentation">{it.kind === 'cmd' ? t.commands : it.kind === 'folder' ? t.folders : t.notes}</li>
        {/if}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <li
          id="pal-{i}"
          data-i={i}
          class="item"
          class:cursor={i === cursor}
          role="option"
          aria-selected={i === cursor}
          onclick={() => run(i)}
          onmousemove={(e) => hover(i, e)}
        >
          <span class="icon" aria-hidden="true">
            {#if it.kind === 'note'}
              <NoteIcon kind={it.icon} tone={it.tone} dash={it.dash} size={13} />
            {:else if it.kind === 'folder'}
              <NoteIcon kind={it.icon} tone={it.tone} size={13} />
            {:else}
              <svg viewBox="0 0 16 16" width="13" height="13"><path d="m5 4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
            {/if}
          </span>
          <span class="title">{it.title}</span>
          {#if it.detail}<span class="detail">{it.kind === 'cmd' ? keyLabel(it.detail) : it.detail}</span>{/if}
        </li>
      {:else}
        <li class="none" role="presentation">{t.none}</li>
      {/each}
    </ul>
  </div>
</div>

<style>
  .palette { width: min(600px, 100%); }
  .input-row {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    padding: 0 var(--sp-4);
    height: 48px;
    border-bottom: 1px solid var(--hairline);
  }
  .prompt { font-family: var(--font-mono); color: var(--color-primary); font-weight: 600; }
  .input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font-size: var(--text-lg);
    color: var(--color-text);
  }
  .input::placeholder { color: var(--ink-3); }
  .list {
    list-style: none;
    overflow-y: auto;
    padding: var(--sp-1) var(--sp-2) var(--sp-2);
    max-height: 56vh;
  }
  .sep { padding: var(--sp-2) var(--sp-2) var(--sp-1); }
  .item {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    height: 34px;
    padding: 0 var(--sp-2);
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-size: var(--text-sm);
  }
  .list { position: relative; }
  .item { position: relative; z-index: 1; }
  .sel-slab {
    position: absolute;
    left: var(--sp-2);
    right: var(--sp-2);
    top: 0;
    border-radius: var(--radius-sm);
    background: linear-gradient(90deg, var(--accent-soft), var(--accent-wash));
    box-shadow: inset 2px 0 0 var(--accent), 0 6px 16px -12px var(--accent-glow);
    pointer-events: none;
    will-change: transform;
  }
  .item.cursor .icon { color: var(--accent); }
  .icon { color: var(--ink-3); display: inline-flex; }
  .item.cursor .icon { color: var(--color-primary); }
  .title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .detail {
    flex: none;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--ink-3);
  }
  .none { padding: var(--sp-4); color: var(--ink-3); font-size: var(--text-sm); text-align: center; }
</style>
