<script module lang="ts">
  // main.ts starts it before the mount.
  export { theme } from '../lib/theme.svelte.ts';
</script>

<script lang="ts">
  // Public reader for a published book (/p/:slug, M3). Anonymous: every
  // request goes through public-api.ts (no token, no cookies, no
  // Referer). Markdown is rendered by the shared sanitised renderer
  // (lib/markdown.ts, DOMPurify); canvases open read-only.
  import { onMount, type Component } from 'svelte';
  import { renderBlocks } from '../lib/markdown.ts';
  import MarkdownView from '../components/MarkdownView.svelte';
  import { memoryLiveText } from '../lib/live-text.ts';
  import { getPublicBook, getPublicNote, publicNotePath, PublicError, type PublicBook, type PublicNote } from './public-api.ts';
  import { setTranscludeHost } from '../lib/transclusion/host.svelte.ts';
  import type { TranscludeHost, TNote } from '../lib/transclusion/transclude.ts';
  import { tick } from 'svelte';
  import t from '../lib/i18n/catalog/publicReader.ts';

  interface Props {
    slug: string;
    noteID: string | null;
    server: string;
    fetchImpl?: typeof fetch;
  }
  const { slug, noteID = null, server, fetchImpl }: Props = $props();

  let book = $state<PublicBook | null>(null);
  let bookError = $state<string | null>(null);
  // svelte-ignore state_referenced_locally
  let currentID = $state<string | null>(noteID);
  let note = $state<PublicNote | null>(null);
  let noteError = $state<string | null>(null);
  let loading = $state(false);
  let Canvas = $state<Component<any> | null>(null);

  const blocks = $derived(note && note.kind === 'markdown' ? renderBlocks(note.body) : []);

  // Transclusion (SPEC-LFM 1.2 §3.16): only notes that are themselves
  // published resolve (the book listing holds nothing else); any other
  // target is a chip without a link. Bodies are cached per updated_at.
  const bodies = new Map<string, Promise<string | null>>();
  // The link resolver loads with the book listing (never before it is
  // usable), so it stays out of the shared eager chunk the app shell loads.
  let linkResolve: typeof import('../lib/link-resolve.ts') | null = null;
  const publicHost: TranscludeHost = {
    resolve: (target, from) => {
      if (!target) return from;
      if (!book || !linkResolve) return null;
      const { resolveLinkPath, displayTarget } = linkResolve;
      // The book's link resolver (link-resolve.ts: relative, root,
      // unique file name), then the title.
      const md = book.notes.filter((n) => n.kind === 'markdown');
      const hit = resolveLinkPath(md, from?.path ?? '', target);
      if (hit) return hit;
      const want = displayTarget(target).toLowerCase().replace(/\.md$/i, '');
      return md.find((n) => (n.title ?? '').trim().normalize('NFC').toLowerCase() === want) ?? null;
    },
    load: (n) => {
      const k = `${n.id}\u0000${n.updated_at ?? ''}`;
      let p = bodies.get(k);
      if (!p) {
        p = getPublicNote(server, slug, n.id, fetchImpl).then((r) => r.body, () => null);
        bodies.set(k, p);
      }
      return p;
    },
    linkable: (n) => !!n,
  };
  setTranscludeHost(publicHost);
  const selfNote = $derived(note ? (book?.notes.find((n) => n.id === note!.id) ?? null) : null);
  const canvasDoc = $derived(note && note.kind === 'canvas' ? memoryLiveText(note.body, false) : null);

  function errText(e: unknown): string {
    return e instanceof PublicError ? e.message : t.loadFailed;
  }

  async function open(id: string, push = true): Promise<void> {
    currentID = id;
    loading = true;
    noteError = null;
    try {
      const n = await getPublicNote(server, slug, id, fetchImpl);
      if (currentID !== id) return;
      note = n;
      document.title = `${n.title} · ${book?.name ?? 'lumi'}`;
      if (n.kind === 'canvas' && !Canvas) Canvas = (await import('../components/canvas/CanvasView.svelte')).default as Component<any>;
      if (push) history.pushState({ id }, '', publicNotePath(slug, id));
    } catch (e) {
      if (currentID === id) noteError = errText(e);
    } finally {
      if (currentID === id) loading = false;
    }
  }

  async function loadCanvasFile(path: string): Promise<string | null> {
    const ref = book?.notes.find((n) => n.path === path || n.path === path.replace(/^\/+/, ''));
    if (!ref || ref.kind !== 'markdown') return null;
    try {
      return (await getPublicNote(server, slug, ref.id, fetchImpl)).body;
    } catch {
      return null;
    }
  }

  onMount(() => {
    const onPop = (e: PopStateEvent) => {
      const id = (e.state as { id?: string } | null)?.id;
      if (id) void open(id, false);
      else {
        note = null;
        currentID = null;
      }
    };
    window.addEventListener('popstate', onPop);
    void (async () => {
      try {
        const [b, lr] = await Promise.all([getPublicBook(server, slug, fetchImpl), import('../lib/link-resolve.ts')]);
        linkResolve = lr;
        book = b;
        document.title = book.name;
        if (currentID) await open(currentID, false);
      } catch (e) {
        bookError = errText(e);
      }
    })();
    return () => {
      window.removeEventListener('popstate', onPop);
    };
  });

  function onLink(e: MouseEvent): void {
    // `[[…]]` links and transclusion headers: published notes only.
    const wl = (e.target as HTMLElement).closest?.('[data-wiki-link]')?.getAttribute('data-wiki-link');
    if (wl != null) {
      e.preventDefault();
      const name = wl.split('#')[0].trim();
      const ref = name ? publicHost.resolve(name, selfNote) : selfNote;
      const sub = wl.includes('#') ? wl.slice(wl.indexOf('#') + 1).trim() : '';
      if (!ref) return;
      void (ref.id === currentID ? Promise.resolve() : open(ref.id)).then(async () => {
        if (!sub) return;
        await tick();
        const root = document.querySelector<HTMLElement>('[data-testid="public-note"] .md-body');
        const m = await import('../lib/transclusion/reveal.ts');
        m.revealInRendered(root, sub);
      });
      return;
    }
    // Internal note links resolve inside the published book only, exact
    // like in the app (links contract §1): relative to this note's
    // folder, `/` = book root; `#Título` / `#^id` scroll there.
    const a = (e.target as HTMLElement).closest?.('a');
    const href = a?.getAttribute('href');
    if (!a || !href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('//') || !book || !linkResolve) return;
    const ref = linkResolve.resolveMarkdownHref(book.notes, selfNote?.path ?? '', href);
    if (!ref) return;
    e.preventDefault();
    let sub = href.includes('#') ? href.slice(href.indexOf('#') + 1) : '';
    try {
      sub = decodeURIComponent(sub);
    } catch {
      // keep as written
    }
    void (ref.id === currentID ? Promise.resolve() : open(ref.id)).then(async () => {
      if (!sub.trim()) return;
      await tick();
      const root = document.querySelector<HTMLElement>('[data-testid="public-note"] .md-body');
      const m = await import('../lib/transclusion/reveal.ts');
      m.revealInRendered(root, sub.trim());
    });
  }
</script>

<div class="pub" data-testid="public-reader">
  <header class="pub-bar">
    <span class="pub-name">{book?.name ?? slug}</span>
    <span class="pub-note">{t.badge}</span>
  </header>
  {#if bookError}
    <p class="pub-error" role="alert" data-testid="public-error">{bookError}</p>
  {:else if !book}
    <p class="pub-muted">{t.loading}</p>
  {:else}
    <div class="pub-body">
      <nav class="pub-list" aria-label={t.notesLabel}>
        {#if book.notes.length === 0}<p class="pub-muted">{t.empty}</p>{/if}
        <ul>
          {#each book.notes as n (n.id)}
            <li><a href={publicNotePath(slug, n.id)} class:active={n.id === currentID} onclick={(e) => { e.preventDefault(); void open(n.id); }}>{n.title || n.path}</a></li>
          {/each}
        </ul>
      </nav>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <main class="pub-main" onclick={onLink}>
        {#if noteError}
          <p class="pub-error" role="alert">{noteError}</p>
        {:else if loading && !note}
          <p class="pub-muted">{t.loading}</p>
        {:else if note?.kind === 'canvas' && Canvas && canvasDoc}
          <div class="pub-canvas"><Canvas doc={canvasDoc} title={note.title} mode="read" autofocus={false} loadNote={loadCanvasFile} /></div>
        {:else if note}
          <article class="rendered lumi-prose" data-testid="public-note">
            <h1 class="rendered-title">{note.title}</h1>
            <MarkdownView {blocks} self={selfNote} />
          </article>
        {:else}
          <p class="pub-muted">{t.pick}</p>
        {/if}
      </main>
    </div>
  {/if}
</div>

<style>
  .pub { display: flex; flex-direction: column; height: 100vh; background: var(--color-background); color: var(--color-text); }
  .pub-bar { display: flex; align-items: baseline; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--hairline); }
  .pub-name { font-weight: 700; }
  .pub-note, .pub-muted { color: var(--color-text-dim); font-size: var(--text-sm); }
  .pub-muted { padding: 16px; }
  .pub-error { margin: 16px; color: var(--color-error); }
  .pub-body { display: flex; flex: 1; min-height: 0; }
  .pub-list { width: 260px; flex: none; overflow: auto; border-right: 1px solid var(--hairline); padding: 8px; }
  .pub-list ul { list-style: none; margin: 0; padding: 0; }
  .pub-list a { display: block; padding: 4px 8px; border-radius: var(--radius); color: inherit; text-decoration: none; font-size: var(--text-sm); }
  .pub-list a:hover { background: var(--tint-hover); }
  .pub-list a.active { color: var(--color-primary); background: var(--tint-hover); }
  .pub-main { flex: 1; min-width: 0; overflow: auto; }
  .pub-main article { padding: 32px 24px 80px; margin: 0 auto; }
  .pub-canvas { height: 100%; }
  @media (max-width: 640px) {
    .pub-body { flex-direction: column; }
    .pub-list { width: auto; max-height: 30vh; border-right: none; border-bottom: 1px solid var(--hairline); }
  }
</style>
