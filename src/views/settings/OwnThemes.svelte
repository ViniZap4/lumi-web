<script lang="ts">
  // Settings → Appearance: the person's own themes (SPEC-THEMES §8.4, §9).
  // A file is read here, shown, and kept only when they say so; it never
  // takes the place of another theme by itself. Choosing one is in the lists
  // below, with the built-ins.
  import { onMount, tick } from 'svelte';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/themeFile.ts';
  import { downloadText } from '../../lib/offline.svelte.ts';
  import { unpack } from '../../lib/themes.ts';
  import { MAX_THEMES, exportTheme, freeId, ownThemes, readThemeFile, type Candidate, type OwnTheme } from '../../lib/themes/own.svelte.ts';
  import { findBuiltin, textOf } from '../../lib/themes/catalogue.ts';
  import { clip, type Diag } from '../../lib/themes/file.ts';
  import { textOfDiag } from '../../lib/themes/messages.ts';

  let root = $state<HTMLElement | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let pending = $state.raw<readonly Candidate[]>([]);
  let notice = $state('');
  let removed = $state.raw<OwnTheme | null>(null);
  /** The Tab stop of the list; j/k walk it. */
  let stop = $state('');
  const acts = $derived(ownThemes.list.flatMap((x) => [`e:${x.id}`, `r:${x.id}`]));
  const tab = (k: string): 0 | -1 => ((acts.includes(stop) ? stop : acts[0]) === k ? 0 : -1);

  onMount(() => ownThemes.load(true));

  function say(text: string, undo: OwnTheme | null = null): void {
    notice = text;
    removed = undo;
  }
  async function focusOn(...selectors: string[]): Promise<void> {
    await tick();
    for (const s of selectors) {
      const el = root?.querySelector<HTMLElement>(s);
      if (el) return el.focus();
    }
  }

  /** Reads what was picked or dropped. */
  export async function take(files: Iterable<File>): Promise<void> {
    const all = [...files];
    if (!all.length) return;
    say(all.length > MAX_THEMES ? fmt(t.full, { max: MAX_THEMES }) : '');
    for (const f of all.slice(0, MAX_THEMES)) {
      const read = await readThemeFile(f);
      pending = [...pending, ...read]; // as it is now: an answer may have come meanwhile
    }
    void focusOn('.pending button');
  }

  function done(c: Candidate): void {
    pending = pending.filter((x) => x !== c);
    void focusOn('.pending button', '.add');
  }
  function keep(c: Candidate, replace = false): void {
    const before = replace && ownThemes.has(c.theme!.id) ? c.theme!.id : null;
    const kept = ownThemes.add(c, replace);
    // Nothing changed, so it stays here, still to be answered.
    if (!kept) return say(replace && ownThemes.has(c.theme!.id) ? fmt(t.notReplaced, { name: ownThemes.label(c.theme!.id) }) : fmt(t.full, { max: MAX_THEMES }));
    say(fmt(!kept.saved ? t.unsaved : kept.id === before ? t.replaced : t.added, { name: ownThemes.label(kept.id) }));
    done(c);
  }
  function remove(x: OwnTheme): void {
    const name = nameOf(x);
    ownThemes.remove(x.id);
    say(fmt(t.removed, { name }), x);
    void focusOn('.undo');
  }
  function undo(x: OwnTheme): void {
    const back = ownThemes.restore(x);
    if (!back) return; // its id is free, so there is nothing it could fail to replace
    say(fmt(back.saved ? t.back : t.unsaved, { name: nameOf(back) }));
    stop = `r:${back.id}`;
    void focusOn('.own-act[tabindex="0"]', '.add');
  }
  function save(x: OwnTheme): void {
    const f = exportTheme(x);
    downloadText(f.name, f.text);
    say(fmt(t.exported, { file: f.name }));
  }
  /** The built-in this one stands in for (§8.1): one lumi added later. */
  const replaced = (id: string): string | null => {
    const b = findBuiltin(id);
    return b?.id === id ? textOf(b.name) : null;
  };
  const nameOf = (x: OwnTheme): string => ownThemes.label(x.id);
  const SHOWN = 20;
</script>

{#snippet preview(colors: string)}
  {@const c = unpack('', colors)}
  <span class="own-preview" aria-hidden="true" style:background={c.background} style:color={c.text} style:border-color={c.border}>Aa{#each [c.primary, c.secondary, c.accent] as color, i (i)}<i style:background={color}></i>{/each}</span>
{/snippet}

{#snippet problems(list: Diag[], kind: 'errors' | 'warnings', format?: Candidate['format'])}
  <ul class="own-problems">{#each list.slice(0, SHOWN) as d, i (i)}<li>{textOfDiag(d, kind, format)}</li>{/each}{#if list.length > SHOWN}<li>{plural(t.more, list.length - SHOWN)}</li>{/if}</ul>
{/snippet}

<div class="row stack own" bind:this={root} data-testid="own-themes">
  <div class="own-head">
    <div class="row-text"><span class="row-title">{t.title}</span><span class="row-desc">{t.desc}</span></div>
    <button type="button" class="ui-btn add" onclick={() => input?.click()}>{t.add}</button>
    <input bind:this={input} type="file" multiple hidden accept=".yaml,.yml,.itermcolors,.toml,.json,.jsonc" data-testid="theme-file" onchange={(e) => { const el = e.currentTarget; void take([...(el.files ?? [])]); el.value = ''; }} />
  </div>
  <p class="row-desc own-notice" class:empty={!notice}><span role="status">{notice}</span>{#if removed}{@const x = removed}<button type="button" class="ui-btn sm undo" onclick={() => undo(x)}>{t.undo}</button>{/if}</p>

  {#if pending.length}
    <ul class="pending" aria-label={t.pending}>
      {#each pending as c (c)}
        <li data-testid="theme-pending">
          {#if c.theme}
            {@const id = c.theme.id}
            {@const free = freeId(id, ownThemes.taken)}
            <div class="own-line">
              {@render preview(c.theme.colors)}
              <span class="own-name">{c.theme.name}</span>
              <span class="row-desc">{t[c.theme.appearance]}{#if c.theme.author}{' · '}{fmt(t.by, { author: c.theme.author })}{/if}</span>
            </div>
            {#if free !== id}<p class="row-desc">{fmt(t.willBe, { id: clip(id), free })}</p>{/if}
            {#if c.warnings.length}{@render problems(c.warnings, 'warnings')}{/if}
            {#if c.from}
              <details class="row-desc"><summary>{t.sources}</summary>
                <ul class="own-sources">{#each Object.entries(c.from) as [slot, from] (slot)}<li><code>{slot} ← {from}</code></li>{/each}</ul>
              </details>
            {/if}
            <div class="own-actions">
              <button type="button" class="ui-btn sm primary" onclick={() => keep(c)}>{t.keep}</button>
              {#if ownThemes.has(id)}<button type="button" class="ui-btn sm" onclick={() => keep(c, true)}>{t.replace}</button>{/if}
              <button type="button" class="ui-btn sm" onclick={() => done(c)}>{t.discard}</button>
            </div>
          {:else}
            <div role="alert"><span class="own-name">{fmt(t.failed, { file: c.source })}</span>{@render problems(c.errors, 'errors', c.format)}</div>
            <div class="own-actions"><button type="button" class="ui-btn sm" onclick={() => done(c)}>{t.dismiss}</button></div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if ownThemes.list.length}
    <ul class="own-list" aria-label={t.list}>
      {#each ownThemes.list as x (x.id)}
        <li data-testid="own-theme">
          <div class="own-line">
            {#if x.theme}{@render preview(x.theme.colors)}{/if}
            <span class="own-name">{nameOf(x)}</span>
            <span class="row-desc">{x.theme ? t[x.theme.appearance] : t.broken}{#if x.theme?.author}{' · '}{fmt(t.by, { author: x.theme.author })}{/if}{#if !x.saved}{' · '}{t.tabOnly}{/if}</span>
            <span class="own-actions">
              <button type="button" class="ui-btn sm own-act" tabindex={tab(`e:${x.id}`)} onfocus={() => (stop = `e:${x.id}`)} disabled={!x.src} aria-label={fmt(t.exportOf, { name: nameOf(x) })} onclick={() => save(x)}>{t.export}</button>
              <button type="button" class="ui-btn sm own-act" tabindex={tab(`r:${x.id}`)} onfocus={() => (stop = `r:${x.id}`)} aria-label={fmt(t.removeOf, { name: nameOf(x) })} onclick={() => remove(x)}>{t.remove}</button>
            </span>
          </div>
          {#if replaced(x.id)}<p class="row-desc">{fmt(t.notices.replaces, { name: replaced(x.id)! })}</p>{/if}
          {#if x.errors.length}{@render problems(x.errors, 'errors')}
          {:else if x.warnings.length}<details class="row-desc"><summary>{plural(t.warned, x.warnings.length)}</summary>{@render problems(x.warnings, 'warnings')}</details>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .row.own { border-bottom: 0; }
  .own-head,
  .own-line,
  .own-actions {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    flex-wrap: wrap;
  }
  .own-head .row-text { flex: 1; min-width: 240px; }
  .own-notice { display: flex; align-items: center; gap: var(--sp-3); }
  .own-notice.empty { margin: 0; height: 0; }
  ul { list-style: none; margin: 0; padding: 0; }
  .pending,
  .own-list { display: flex; flex-direction: column; }
  .pending { gap: var(--sp-3); }
  .pending li[data-testid] {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-3);
    border: 1px solid var(--hairline);
    border-radius: var(--radius);
  }
  .own-list li[data-testid] { padding: var(--sp-2) 0; border-top: 1px solid var(--hairline); }
  .own-line .own-actions { margin-left: auto; gap: var(--sp-2); }
  .own-name { font-size: var(--text-sm); overflow-wrap: anywhere; }
  .own-preview {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border: 1px solid;
    border-radius: 5px;
    font-size: var(--text-xs);
  }
  .own-preview i { width: 7px; height: 7px; border-radius: 50%; }
  .own-problems,
  .own-sources { font-size: var(--text-xs); color: var(--color-text-dim); line-height: 1.55; overflow-wrap: anywhere; }
  .own-sources { columns: 2; }
  details > summary { cursor: pointer; }
</style>
