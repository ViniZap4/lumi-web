<script lang="ts">
  // "Transformar em issue" / "Transformar em nota" (SPEC-PROJECTS-V2 §7.1).
  // A small keyboard dialog over the stage: pick the project (unless the
  // project view fixed it), see what the executor would replace (a dry run
  // of `issue.adopt`: nothing is written until ⏎), optionally move the note
  // to the issues folder. On an issue it asks before `issue.release`, and
  // offers to release the children when it has some. Esc cancels.
  import { onMount, tick } from 'svelte';
  import { adoptHost, type AdoptRequest } from '../../lib/projects2/adopt-host.svelte.ts';
  import { loadBookModel } from '../../lib/projects2/p2book.ts';
  import { P2Error, readProjects } from '../../lib/projects2/p2api.ts';
  import { adoptNote, previewAdopt, releaseIssue, type AdoptResult } from '../../lib/projects2/p21ops.ts';
  import { loadNote } from '../../lib/note-content.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import type { ProjectNote } from '../../lib/projects2/types.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/p21.ts';

  const { req }: { req: AdoptRequest } = $props();

  let mode = $state<'loading' | 'adopt' | 'release' | 'error'>('loading');
  let error = $state('');
  let projects = $state.raw<ProjectNote[]>([]);
  let project = $state('');
  let relocate = $state(false);
  let key = $state('');
  let kids = $state(0);
  let preview = $state.raw<AdoptResult | null>(null);
  let previewing = $state(false);
  let busy = $state(false);
  let root = $state<HTMLElement | null>(null);

  const stem = (p: string): string => (p.split('/').pop() ?? p).replace(/\.md$/, '');
  const name = $derived(stem(req.notePath));
  const replaced = $derived(Object.entries(preview?.replaced ?? {}));

  onMount(() => {
    void init();
  });

  async function init(): Promise<void> {
    try {
      if (books.isReadOnly(req.vaultID)) {
        error = t.adopt.readOnly;
        return void (mode = 'error');
      }
      const model = await loadBookModel(req.vaultID);
      if (model.model !== 2) {
        error = t.adopt.needsV2;
        return void (mode = 'error');
      }
      const id = req.noteID ?? notes.list.find((n) => n.path === req.notePath)?.id;
      let fm: Record<string, unknown> = {};
      if (id) fm = ((await loadNote(req.vaultID, id)).content.frontmatter as Record<string, unknown> | null) ?? {};
      const isIssue = fm.lumi === 'issue';
      key = String(fm.key ?? '');
      if (req.mode === 'release' || (isIssue && req.mode !== 'adopt')) {
        mode = 'release';
      } else {
        projects = (await readProjects(req.vaultID)).filter((p) => !p.overview && p.status !== 'archived');
        if (!projects.length) {
          error = t.adopt.noProjects;
          return void (mode = 'error');
        }
        project = req.project ?? projects[0].path;
        mode = 'adopt';
        void runPreview();
      }
    } catch (e) {
      error = (e as Error).message || t.adopt.failed;
      mode = 'error';
    }
    await tick();
    root?.focus();
  }

  let gen = 0;
  async function runPreview(): Promise<void> {
    if (!project) return;
    const g = ++gen;
    previewing = true;
    try {
      const r = await previewAdopt(req.vaultID, { note: req.notePath, project, relocate });
      if (g === gen) preview = r;
    } catch (e) {
      if (g === gen) {
        preview = null;
        error = (e as Error).message;
      }
    } finally {
      if (g === gen) previewing = false;
    }
  }

  $effect(() => {
    void project;
    void relocate;
    if (mode === 'adopt') {
      error = '';
      void runPreview();
    }
  });

  function done(): void {
    req.ondone?.();
    adoptHost.close();
  }

  async function confirm(orphan = false): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      if (mode === 'adopt') {
        const r = await adoptNote(req.vaultID, { note: req.notePath, project, relocate });
        if (r.conflict) toasts.push(t.adopt.moved + ': ' + t.adopt.failed, 'warn');
        done();
      } else if (mode === 'release') {
        await releaseIssue(req.vaultID, key || req.notePath, { orphan });
        done();
      }
    } catch (e) {
      const err = e as P2Error;
      if (mode === 'release' && err.code === 'conflict' && !orphan) {
        kids = Number(/\d+/.exec(err.message)?.[0] ?? 1) || 1;
        error = fmt(t.release.askOrphans, { key: key || name, n: kids });
      } else error = err.message || (mode === 'release' ? t.release.failed : t.adopt.failed);
    } finally {
      busy = false;
    }
  }

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      adoptHost.close();
    } else if (e.key === 'Enter' && !(e.target as HTMLElement).closest('select, button')) {
      e.preventDefault();
      void confirm(kids > 0);
    }
  }
</script>

<div class="ad-scrim" role="presentation" onmousedown={(e) => { if (e.target === e.currentTarget) adoptHost.close(); }}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="ad" role="dialog" aria-modal="true" aria-label={mode === 'release' ? t.release.title : t.adopt.title} tabindex="-1" bind:this={root} onkeydown={onkey} data-testid="adopt-dialog">
    <h3>{mode === 'release' ? t.release.title : t.adopt.title}</h3>
    <p class="ad-note"><span>{t.adopt.note}</span> {name}</p>

    {#if mode === 'loading'}
      <p class="ad-muted" aria-busy="true">{t.adopt.previewing}</p>
    {:else if mode === 'error'}
      <p class="ad-err" role="alert">{error}</p>
    {:else if mode === 'adopt'}
      <label class="ad-row">
        <span>{t.adopt.project}</span>
        <select bind:value={project} disabled={!!req.project} aria-label={t.adopt.project}>
          {#each projects as p (p.path)}<option value={p.path}>{p.title}</option>{/each}
        </select>
      </label>
      <label class="ad-chk"><input type="checkbox" bind:checked={relocate} /> {t.adopt.relocate}</label>
      <div class="ad-prev" aria-live="polite" data-testid="adopt-preview">
        {#if previewing && !preview}
          <p class="ad-muted">{t.adopt.previewing}</p>
        {:else if replaced.length}
          <p>{t.adopt.preview}</p>
          <ul>
            {#each replaced as [f, old] (f)}<li><code>{f}</code>: {typeof old === 'string' ? old : JSON.stringify(old)}</li>{/each}
          </ul>
        {:else}
          <p class="ad-muted">{t.adopt.previewNone}</p>
        {/if}
      </div>
      {#if error}<p class="ad-err" role="alert">{error}</p>{/if}
    {:else}
      <p class="ad-ask">{fmt(t.release.ask, { key: key || name })}</p>
      {#if error}<p class="ad-err" role="alert">{error}</p>{/if}
    {/if}

    <div class="ad-actions">
      <button type="button" class="ui-btn ghost sm" onclick={() => adoptHost.close()}>{t.adopt.cancel}</button>
      {#if mode === 'adopt'}
        <button type="button" class="ui-btn sm primary" disabled={busy || previewing || !project} onclick={() => void confirm()} data-testid="adopt-confirm">{t.adopt.confirm}</button>
      {:else if mode === 'release'}
        <button type="button" class="ui-btn sm primary" disabled={busy} onclick={() => void confirm(kids > 0)} data-testid="release-confirm">{kids > 0 ? t.release.orphans : t.release.confirm}</button>
      {/if}
    </div>
  </div>
</div>

<style>
  .ad-scrim { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; background: color-mix(in oklch, black 38%, transparent); }
  .ad { width: min(30rem, calc(100vw - 2rem)); background: var(--surface-0); border: 1px solid var(--hairline); border-radius: var(--radius-lg, 12px); padding: var(--sp-4); box-shadow: var(--shadow-3, 0 18px 50px rgb(0 0 0 / 0.3)); outline: none; display: flex; flex-direction: column; gap: var(--sp-2); }
  h3 { margin: 0; font-size: var(--text-md); }
  .ad-note { margin: 0; font-size: var(--text-sm); color: var(--ink-2); }
  .ad-note span { color: var(--ink-3); margin-right: 6px; }
  .ad-row { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--text-sm); }
  .ad-row span { width: 7ch; color: var(--ink-3); }
  .ad-row select { flex: 1; font: inherit; background: var(--surface-1); color: var(--ink-1); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 3px var(--sp-2); }
  .ad-chk { font-size: var(--text-sm); display: flex; gap: 6px; align-items: center; color: var(--ink-2); }
  .ad-prev { font-size: var(--text-sm); min-height: 2.4em; }
  .ad-prev p { margin: 0 0 4px; }
  .ad-prev ul { margin: 0; padding-left: 1.2em; }
  .ad-prev code { font-family: var(--font-mono); font-size: var(--text-xs); }
  .ad-ask { margin: 0; font-size: var(--text-sm); }
  .ad-muted { color: var(--ink-3); }
  .ad-err { color: var(--color-warning); font-size: var(--text-sm); margin: 0; }
  .ad-actions { display: flex; justify-content: flex-end; gap: var(--sp-2); margin-top: var(--sp-2); }
</style>
