<script lang="ts">
  // The folder style picker (SPEC-CORES-TIPOS §7.5), opened with `s` on
  // an explorer folder, "Estilo…" in its context menu or the palette's
  // "Estilo da pasta…". Two lines, Cor and Ícone: h/l move within a
  // line, j/k switch lines, every row of the book previews live, Enter
  // applies (one settings write), Esc reverts, x clears, i toggles
  // "Aplicar às subpastas". Under the folder's row; a bottom sheet on
  // narrow screens. People without vault.manage see the style and why
  // they cannot change it. Lazy chunk (never in the shell or editor).
  import { onDestroy, onMount, untrack } from 'svelte';
  import NoteIcon from '../NoteIcon.svelte';
  import { kinds } from '../../lib/kind-index.svelte.ts';
  import { FOLDER_ICONS, folderStyle, type FolderStyleEntry } from '../../lib/kindstyle.ts';
  import { ALL_TONES, isStrongTone, toneVar, validTone } from '../../lib/tones.ts';
  import { canStyleFolders, loadMembers, ownEntry, saveFolderStyles, setFolderStyle } from '../../lib/folder-styles.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/folderStyle.ts';
  import { heldOnce } from '../../lib/held-key.ts';

  interface Props {
    vaultID: string;
    /** The folder's book-relative path. */
    path: string;
    name: string;
    /** A bottom sheet (narrow screens). */
    sheet?: boolean;
    /** Position under the row, in the explorer panel's coordinates. */
    anchor?: { top: number; left: number } | null;
    /** Closed; `message` is a status line for the explorer's footer. */
    onclose: (message?: string) => void;
  }
  const { vaultID, path, name, sheet = false, anchor = null, onclose }: Props = $props();

  const TONES: (string | null)[] = [null, ...ALL_TONES];
  const ICONS: readonly string[] = FOLDER_ICONS;

  // The stored list when the picker opened (Esc returns to it).
  const stored: readonly FolderStyleEntry[] = untrack(() => kinds.folders(vaultID));
  const own = untrack(() => ownEntry(stored, path));
  let tone = $state<string | null>(validTone(own?.tone) ? own!.tone! : null);
  let icon = $state<string>(own?.icon && ICONS.includes(own.icon) ? own.icon : 'folder');
  let inherit = $state(own?.inherit !== false);
  let line = $state<0 | 1>(0);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let deniedByServer = $state(false);

  const can = $derived(deniedByServer ? false : canStyleFolders(vaultID));
  const draft = $derived(setFolderStyle(stored, path, { tone, icon, inherit }));
  const effective = $derived(folderStyle(path, draft));
  /** With no own tone: the ancestor whose tone this folder inherits. */
  const from = $derived.by(() => {
    if (tone) return null;
    const segs = path.split('/');
    for (let n = segs.length - 1; n > 0; n--) {
      const p = segs.slice(0, n).join('/');
      const e = draft.find((x) => x.path === p);
      if (e && validTone(e.tone)) return e.inherit === false ? null : { path: p, tone: e.tone! };
    }
    return null;
  });

  // Live preview on every surface that shows folders (one kind-index draft).
  $effect(() => {
    const list = can === false ? null : draft;
    kinds.previewFolders(vaultID, list);
  });
  onDestroy(() => kinds.previewFolders(vaultID, null));

  let root = $state<HTMLElement | null>(null);
  onMount(() => {
    loadMembers(vaultID);
    root?.focus({ preventScroll: true });
  });

  function toneName(v: string | null): string {
    if (!v) return t.none;
    if (/^[1-6]$/.test(v)) return fmt(t.tones.palette, { n: v });
    if (isStrongTone(v)) return fmt(t.tones.strong, { tone: (t.tones as Record<string, string>)[v.slice(0, -7)] ?? v });
    return (t.tones as Record<string, string>)[v] ?? v;
  }
  const iconName = (v: string): string => (t.icons as Record<string, string>)[v] ?? v;
  const swatch = (v: string | null): string | undefined => (v ? (toneVar(v) ?? undefined) : undefined);

  function step(d: number): void {
    if (line === 0) {
      const i = TONES.indexOf(tone);
      tone = TONES[(i + d + TONES.length) % TONES.length];
    } else {
      const i = ICONS.indexOf(icon);
      icon = ICONS[(i + d + ICONS.length) % ICONS.length];
    }
  }

  async function write(list: FolderStyleEntry[], cleared: boolean): Promise<void> {
    if (can === false || saving) return;
    saving = true;
    error = null;
    const r = await saveFolderStyles(vaultID, list);
    saving = false;
    if (r.ok) return onclose(fmt(cleared ? t.cleared : t.saved, { name }));
    if (r.denied) deniedByServer = true;
    else error = fmt(t.saveError, { reason: r.message });
  }

  function apply(): void {
    if (can === false) return onclose();
    const unchanged = JSON.stringify(draft) === JSON.stringify(stored);
    if (unchanged) return onclose();
    void write(draft, !draft.some((e) => e.path === path));
  }

  function clear(): void {
    tone = null;
    icon = 'folder';
    inherit = true;
    if (!own) return onclose();
    void write(setFolderStyle(stored, path, null), true);
  }

  function onKey(e: KeyboardEvent): void {
    // The explorer and the app never see the picker's keys.
    e.stopPropagation();
    if (e.key === 'Tab') return;
    const tgt = e.target as HTMLElement | null;
    if (tgt?.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (heldOnce(e)) return;
    e.preventDefault();
    switch (e.key) {
      case 'Escape':
      case 'q':
        return onclose();
      case 'Enter':
        return apply();
    }
    if (can === false) return;
    switch (e.key) {
      case 'h':
      case 'ArrowLeft':
        return step(-1);
      case 'l':
      case 'ArrowRight':
        return step(1);
      case 'j':
      case 'ArrowDown':
        line = 1;
        return;
      case 'k':
      case 'ArrowUp':
        line = 0;
        return;
      case 'x':
        return clear();
      case 'i':
        inherit = !inherit;
        return;
    }
  }

  const style = $derived(!sheet && anchor ? `top: ${anchor.top}px; left: ${anchor.left}px` : undefined);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="fs"
  class:sheet
  class:anchored={!sheet && !!anchor}
  role="dialog"
  aria-label={fmt(t.label, { name })}
  tabindex="-1"
  bind:this={root}
  onkeydown={onKey}
  {style}
  data-testid="folder-style-picker"
>
  <header class="fs-head">
    <span class="fs-ic"><NoteIcon kind={effective.icon} tone={effective.tone} size={16} /></span>
    <strong class="fs-name">{fmt(t.title, { name })}</strong>
    {#if from}<span class="fs-from">{fmt(t.inherited, { tone: toneName(from.tone), path: from.path })}</span>{/if}
  </header>

  <div class="fs-line" class:on={line === 0 && can !== false} role="radiogroup" aria-label={t.tone} data-testid="fs-tones">
    <span class="fs-lab">{t.tone}</span>
    <div class="fs-sw">
      {#each TONES as v (v ?? '')}
        <button
          type="button"
          class="sw"
          class:sel={tone === v}
          class:none={!v}
          class:strong={!!v && isStrongTone(v)}
          role="radio"
          aria-checked={tone === v}
          aria-label={toneName(v)}
          title={toneName(v)}
          tabindex="-1"
          disabled={can === false}
          style={v ? `--sw: ${swatch(v)}` : undefined}
          data-tone={v ?? ''}
          onclick={() => { line = 0; tone = v; root?.focus(); }}
        ></button>
      {/each}
    </div>
    <span class="fs-val">{toneName(tone)}</span>
  </div>

  <div class="fs-line" class:on={line === 1 && can !== false} role="radiogroup" aria-label={t.icon} data-testid="fs-icons">
    <span class="fs-lab">{t.icon}</span>
    <div class="fs-sw">
      {#each ICONS as v (v)}
        <button
          type="button"
          class="ic"
          class:sel={icon === v}
          role="radio"
          aria-checked={icon === v}
          aria-label={iconName(v)}
          title={iconName(v)}
          tabindex="-1"
          disabled={can === false}
          data-icon={v}
          onclick={() => { line = 1; icon = v; root?.focus(); }}
        ><NoteIcon kind={v} tone={effective.tone} size={16} /></button>
      {/each}
    </div>
    <span class="fs-val">{iconName(icon)}</span>
  </div>

  {#if can === false}
    <p class="fs-denied" role="note" data-testid="fs-denied">{t.denied}</p>
  {:else}
    <div class="fs-foot">
      <label class="fs-inh"><input type="checkbox" bind:checked={inherit} tabindex="-1" disabled={!tone} /> {t.inherit} <kbd>i</kbd></label>
      <span class="fs-sp"></span>
      <button class="ui-btn sm ghost" type="button" onclick={clear} disabled={saving}>{t.clear} <kbd>x</kbd></button>
      <button class="ui-btn sm ghost" type="button" onclick={() => onclose()}>{t.cancel} <kbd>Esc</kbd></button>
      <button class="ui-btn sm primary" type="button" onclick={apply} disabled={saving} data-testid="fs-apply">{saving ? t.saving : t.apply} <kbd>⏎</kbd></button>
    </div>
    <p class="fs-keys" aria-hidden="true"><kbd>h l</kbd> {t.keys.pick} · <kbd>j k</kbd> {t.keys.line} · <kbd>i</kbd> {t.keys.inherit} · <kbd>x</kbd> {t.keys.clear} · <kbd>⏎</kbd> {t.keys.apply} · <kbd>Esc</kbd> {t.keys.back}</p>
  {/if}
  {#if error}<p class="fs-err" role="alert">{error}</p>{/if}
</div>

<style>
  .fs {
    position: absolute;
    z-index: 6;
    left: 50%;
    bottom: 48px;
    transform: translateX(-50%);
    width: min(660px, calc(100% - 24px));
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    background: var(--surface-1);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    box-shadow: var(--elev-3);
    outline: none;
    animation: fs-in var(--spring-snappy-ms) var(--spring-snappy) both;
  }
  .fs.anchored { bottom: auto; transform: none; }
  .fs:focus-visible { box-shadow: var(--elev-3), 0 0 0 2px var(--accent-soft); }
  .fs.sheet { position: fixed; left: 0; right: 0; bottom: 0; transform: none; width: auto; border-radius: var(--radius-xl) var(--radius-xl) 0 0; padding-bottom: calc(12px + env(safe-area-inset-bottom, 0)); animation: fs-up var(--spring-gentle-ms) var(--spring-gentle) both; }
  @keyframes fs-in { from { opacity: 0; translate: 0 -4px; } }
  @keyframes fs-up { from { translate: 0 100%; } }
  .fs-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .fs-ic { display: inline-flex; }
  .fs-name { font-size: var(--text-sm); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fs-from { color: var(--ink-3); font-size: var(--text-xs); white-space: nowrap; }
  .fs-line { display: grid; grid-template-columns: 52px minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 4px 6px; border-radius: var(--radius); }
  .fs-line.on { background: var(--accent-wash); }
  .fs-lab { font-size: var(--text-xs); color: var(--ink-3); }
  .fs-line.on .fs-lab { color: var(--color-text); font-weight: 600; }
  .fs-val { font-size: var(--text-xs); color: var(--ink-2); min-width: 6em; text-align: right; }
  .fs-sw { display: flex; flex-wrap: wrap; gap: 3px; }
  .sw, .ic { flex: none; border: none; padding: 0; cursor: pointer; background: transparent; }
  .sw { width: 16px; height: 16px; border-radius: 50%; background: var(--sw); box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--color-text) 18%, transparent); }
  .sw.strong { box-shadow: inset 0 0 0 2px color-mix(in oklch, var(--color-text) 45%, transparent); }
  .sw.none { background: linear-gradient(135deg, transparent 45%, var(--ink-3) 45% 55%, transparent 55%), var(--surface-0); }
  .ic { width: 26px; height: 24px; display: inline-grid; place-items: center; border-radius: var(--radius-sm); color: var(--ink-2); }
  .ic:hover, .sw:hover { filter: brightness(1.1); }
  .sw.sel { outline: 2px solid var(--color-text); outline-offset: 2px; }
  .ic.sel { background: var(--accent-soft); outline: 1px solid var(--accent); }
  .sw:disabled, .ic:disabled { cursor: default; }
  .fs-foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .fs-inh { display: inline-flex; align-items: center; gap: 5px; font-size: var(--text-xs); color: var(--ink-2); }
  .fs-sp { flex: 1; }
  .fs-keys { margin: 0; font-size: var(--text-2xs); color: var(--ink-4); }
  .fs.sheet .fs-keys { display: none; }
  .fs-denied { margin: 2px 0 0; font-size: var(--text-sm); color: var(--ink-2); }
  .fs-err { margin: 0; font-size: var(--text-xs); color: var(--color-error); }
  kbd { font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--ink-3); }
  @media (prefers-reduced-motion: reduce) { .fs, .fs.sheet { animation: none; } }
</style>
