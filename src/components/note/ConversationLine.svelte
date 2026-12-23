<script lang="ts">
  // The conversation line (docs/SPEC-QUADRO-VIVO.md §10.5): one quiet line
  // pinned to the bottom of the note column, in the panel and in a whole
  // note. It summarises the note's comments (lib/notaline.ts `summarise`):
  // the new-activity dot, the open threads, the latest activity, resolved,
  // pending and a draft. With nothing to say there is no line (a hint shows
  // on hover of the bottom edge, or as an `f` target). A click, `Enter` on
  // its panel row, `Space v c` or `C` opens the sheet in its place; `Esc`
  // there returns focus where it came from. Hosts reach it with `open()` or
  // the `lumi:conv` DOM event (the shell's `Space v c` / `C`).
  import { onMount, tick, untrack, type Component } from 'svelte';
  import { summarise } from '../../lib/notaline.ts';
  import { convThreads } from '../../lib/comment-heads.ts';
  import { draftOf, markSeen, pendingIn, pendingOf, seenOf } from '../../lib/conv-local.ts';
  import { going, sheetOpened } from '../../lib/send-waiting.ts';
  import { offline } from '../../lib/offline.svelte.ts';
  import { accounts } from '../../lib/accounts.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { wallNow, when } from '../../lib/book-time.ts';
  import { animate, DURATION, motionAllowed } from '../../lib/motion.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tn from '../../lib/i18n/catalog/quiet.ts';

  interface Props {
    vaultID: string;
    noteID: string;
    /** The whole note text (comments included). */
    body: string;
    /** While editing: the live text, read 300 ms after typing stops (never
     *  per keystroke). */
    ytext?: { toString(): string; observe(f: () => void): void; unobserve(f: () => void): void } | null;
    me: string;
    readOnly: boolean;
    /** A panel row (`j`/`k` reach it, `Enter` opens the sheet). */
    row?: boolean;
    /** Pinned to the bottom of a scrolling reader (position: sticky). */
    sticky?: boolean;
    /** What scrolls above the line (a hairline shows while text is under it). */
    scroller?: HTMLElement | null;
    /** Bumped to open the sheet with the composer (the board's `C`). */
    compose?: number;
    onchanged?: () => void;
    /** A link clicked in a comment (the host's router: wikilinks, `.md`). */
    onlink?: (href: string, e: MouseEvent) => void;
  }
  const { vaultID, noteID, body: given, ytext = null, me, readOnly, row = false, sticky = false, scroller = null, compose = 0, onchanged, onlink }: Props = $props();

  let typed = $state<string | null>(null);
  $effect(() => {
    const y = ytext;
    if (!y) return void (typed = null);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = () => (typed = y.toString());
    const later = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(read, 300);
    };
    read();
    y.observe(later);
    return () => {
      if (timer) clearTimeout(timer);
      y.unobserve(later);
    };
  });
  const body = $derived(typed ?? given);

  // Kept per account; a book whose account is unknown keeps them in memory.
  const scope = $derived(offline.scopeForVault(vaultID));
  const tz = $derived(taskStatuses.zone(vaultID));
  const threads = $derived(convThreads(body));
  // The marker (book wall clock) is set the first time a note with threads
  // is seen here (no dot then) and moves to now when the sheet opens.
  let seen = $state<string | null>(null);
  let rev = $state(0);
  $effect(() => {
    const [s, v, n, any] = [scope, vaultID, noteID, threads.length > 0];
    untrack(() => {
      seen = seenOf(s, v, n);
      if (seen == null && any && !books.isGone(v)) markSeen(s, v, n, wallNow(tz));
    });
  });
  let sheet = $state<{ compose: boolean } | null>(null);
  let closing = $state(false);
  $effect(() => {
    const v = vaultID;
    // In a thread or the raw text it does not list what waits.
    if (sheet && !closing) return untrack(() => sheetOpened(v, () => !wrap?.querySelector('[data-testid="conv-back"], .cs-raw')));
  });
  let Sheet = $state<Component<any> | null>(null);
  let sheetRef = $state<any>(null); // { startComposer(): void } (a lazy component)
  let composing = $state(false);
  const pending = $derived.by(() => (void rev, pendingOf(scope, vaultID, noteID)));
  // Refused ones of the book's other notes too: theirs may be gone.
  const refused = $derived.by(() => (void rev, scope == null ? pending : pendingIn(scope, vaultID)).filter((p) => p.error).length);
  const conv = $derived.by(() => {
    void rev;
    return summarise({ me, last_seen: seen, draft: !composing && !!draftOf(scope, vaultID, noteID).text, pending: pending.filter((p) => !p.error && !going.has(p.key)).length + refused, can_comment: !readOnly, threads });
  });

  // ---- open / close, focus return ---------------------------------------------
  let root = $state<HTMLElement | null>(null);
  let wrap = $state<HTMLElement | null>(null);
  let back: HTMLElement | null = null;
  let size = $state({ max: 320, full: false });

  function scrollParent(el: HTMLElement): HTMLElement | null {
    for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
    return null;
  }
  /** Content height, at least 3 rows, at most min(60 %, column − 160 px);
   *  a narrow column (< 360 px wide or < 480 px tall) gets all of it below
   *  its header and properties. */
  function measure(): void {
    const col = (sticky ? scrollParent(root!) : (root?.closest<HTMLElement>('[data-conv-host]') ?? root?.parentElement)) ?? null;
    if (!col) return;
    const h = col.clientHeight;
    const tall = (q: string) => [...col.querySelectorAll<HTMLElement>(q)].reduce((n, e) => n + e.offsetHeight, 0);
    // The reader's header sits in its scroller's top padding.
    const head = sticky ? Math.max(tall('.reading-head'), parseFloat(getComputedStyle(col).paddingTop) || 0) : tall(':scope > header, :scope > .ef-props');
    const full = col.clientWidth < 360 || h < 480;
    size = { full, max: Math.round(full ? h - head : Math.max(120, Math.min(0.6 * h, h - 160))) };
  }

  export async function open(withComposer = false): Promise<void> {
    if (sheet) {
      if (withComposer) sheetRef?.startComposer();
      return;
    }
    back = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    // The sheet (and the comment planner it reads with) loads on first use.
    Sheet ??= (await import('./ConversationSheet.svelte')).default as Component<any>;
    if (sheet) return;
    measure();
    sheet = { compose: withComposer && !readOnly };
    seen = wallNow(tz);
    // A book that was wiped here gets no marker back.
    if (!books.isGone(vaultID)) markSeen(scope, vaultID, noteID, seen);
    // The sheet rises from the line on snappy (translate only, so nothing
    // reflows); Reduce Motion: a 100 ms dissolve.
    void tick().then(() => {
      if (motionAllowed()) animate(wrap, [{ transform: 'translateY(100%)' }, { transform: 'none' }]);
      else wrap?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 100 });
    });
  }
  export function close(): void {
    if (!sheet) return;
    closing = true;
    const done = () => {
      sheet = null;
      closing = false;
      composing = false;
      rev++;
      if (back?.isConnected) back.focus({ preventScroll: true });
      back = null;
    };
    const a = wrap?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: motionAllowed() ? DURATION.exit : 100 });
    if (a?.finished) void a.finished.then(done, done);
    else done();
  }
  export function toggle(): void {
    if (sheet) close();
    else void open();
  }

  let seenCompose = untrack(() => compose);
  $effect(() => {
    if (compose === seenCompose) return;
    seenCompose = compose;
    untrack(() => void open(true));
  });

  // ---- the line: drops the resolved count, then the latest activity, when narrow
  let drop = $state(0);
  let lineEl = $state<HTMLElement | null>(null);
  let width = $state(0);
  $effect(() => {
    void conv;
    void width;
    drop = 0;
    void tick().then(function fitLine() {
      if (lineEl && drop < 2 && lineEl.scrollWidth > lineEl.clientWidth + 1) {
        drop++;
        void tick().then(fitLine);
      }
    });
  });
  const items = $derived.by((): { text: string; cls?: string }[] => {
    const c = conv;
    const out: { text: string; cls?: string }[] = [];
    if (c.open) out.push({ text: plural(tn.conv.open, c.open) });
    if (c.last && drop < 2) out.push({ text: fmt(c.last.agent ? tn.conv.lastAgent : tn.conv.last, { author: c.last.author, when: when(c.last.at, tz) }) });
    if (c.resolved && (!c.open || drop < 1)) out.push({ text: plural(tn.conv.resolved, c.resolved) });
    if (c.pending > refused) out.push({ text: plural(tn.conv.pending, c.pending - refused) });
    if (refused) out.push({ text: plural(tn.conv.refused, refused), cls: 'refused' });
    if (c.draft) out.push({ text: tn.conv.draft, cls: 'draft' });
    return out;
  });

  // ---- the hairline while text scrolls under the line --------------------------
  let under = $state(false);
  $effect(() => {
    const sc = scroller ?? (sticky && root ? scrollParent(root) : null);
    if (!sc) return;
    const check = () => (under = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1);
    check();
    sc.addEventListener('scroll', check, { passive: true });
    return () => sc.removeEventListener('scroll', check);
  });

  // Pendente comments go out through this book's account only, whatever is
  // on screen (lib/sync.svelte.ts). From here too: when the note opens, the
  // connection is back, or the account signed in again.
  const signedIn = $derived.by(() => {
    const b = books.bookForVault(vaultID);
    return !b || accounts.get(books.accountKeyOf(b))?.status === 'ok';
  });
  const waiting = $derived(pending.some((p) => !p.error));
  function flush(): void {
    if (waiting && signedIn && navigator.onLine !== false) void import('../../lib/projects2/comments-client.ts').then((m) => m.flushPendingComments(vaultID));
  }
  $effect(() => {
    if (signedIn && waiting) untrack(flush);
  });

  onMount(() => {
    const onConv = (e: Event) => {
      const d = (e as CustomEvent<{ compose?: boolean; toggle?: boolean }>).detail ?? {};
      if (d.toggle) toggle();
      else void open(!!d.compose);
    };
    root?.addEventListener('lumi:conv', onConv);
    window.addEventListener('online', flush);
    const onSent = (e: Event) => {
      const d = (e as CustomEvent<{ vault: string; sent?: number }>).detail;
      if (d.vault !== vaultID) return;
      rev++;
      if (d.sent) onchanged?.();
    };
    window.addEventListener('lumi:comments', onSent);
    if (!(vaultID in taskStatuses.prefs)) void taskStatuses.load(vaultID);
    return () => {
      root?.removeEventListener('lumi:conv', onConv);
      window.removeEventListener('online', flush);
      window.removeEventListener('lumi:comments', onSent);
    };
  });
</script>

<div class="qc" class:sticky class:under class:hint={!sheet && !conv.show} bind:this={root} data-conv data-testid="conv">
  {#if sheet && Sheet}
    <div class="qc-sheet" bind:this={wrap}>
      <!-- What is being written belongs to the account it was begun with. -->
      {#key scope}<Sheet bind:this={sheetRef} {vaultID} {noteID} {body} {me} {readOnly} {scope} {tz} {rev} {onlink} compose={sheet.compose} max={size.max} full={size.full} onclose={close} {onchanged} oncomposing={(on: boolean) => { composing = on; rev++; }} />{/key}
    </div>
  {:else if conv.show || conv.hint}
    <button type="button" class="qc-line" bind:this={lineEl} bind:clientWidth={width} data-prow={row ? 'action' : undefined} data-prow-id={row ? 'conv' : undefined} title={tn.conv.title} onclick={() => void open(!conv.show)} data-testid="conv-line">
      {#if !conv.show}
        <span>{tn.conv.hint}</span>
      {:else}
        {#if conv.unread}<i class="new" title={tn.conv.unread} data-testid="conv-unread"></i>{/if}
        {#each items as it, i (i)}{#if i}<span class="sep" aria-hidden="true">·</span>{/if}<span class={it.cls}>{it.text}</span>{/each}
      {/if}
    </button>
  {/if}
</div>

<style>
  .qc { flex: none; position: relative; z-index: 2; background: var(--qc-bg, var(--color-background)); }
  /* Down to the pane's edge: a sticky box stops at its scroller's padding,
     and the text would show in the strip below. */
  .qc.sticky { position: sticky; bottom: calc(-1 * var(--pad-bottom, 0px)); margin-block: auto calc(-1 * var(--pad-bottom, 0px)); }
  .qc::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 1px; background: var(--hairline); opacity: 0; transition: opacity var(--dur-fade, 140ms) var(--ease, ease-out); }
  .qc.under::before { opacity: 1; }
  /* No height at rest: it shows over the gap that ends the page. */
  .qc.hint { height: 0; background: none; }
  .qc.hint::before { display: none; }
  .qc-line { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; width: 100%; height: 28px; padding: 0 var(--qc-pad, 16px); font-size: 12.5px; color: var(--ink-3); white-space: nowrap; overflow: hidden; border-radius: 6px; font-variant-numeric: tabular-nums; transition: color var(--dur-tap, 90ms) var(--ease, ease-out); }
  .qc-line:hover, .qc-line:focus-visible, .qc-line:global(.pd-cur) { color: var(--ink-2); }
  .qc.hint .qc-line { position: absolute; left: 0; right: 0; bottom: 0; background: var(--qc-bg, var(--color-background)); opacity: 0; transition: opacity var(--dur-fade, 140ms) var(--ease, ease-out); }
  .qc.hint:hover .qc-line, .qc.hint .qc-line:focus-visible, .qc.hint .qc-line:global(.pd-cur) { opacity: 1; }
  @media (pointer: coarse) { .qc.hint .qc-line { opacity: 1; } }
  .sep { margin: 0 6px; color: color-mix(in oklch, var(--ink-3) 55%, transparent); }
  .new { flex: none; width: 6px; height: 6px; margin-right: 8px; border-radius: 50%; background: var(--accent); }
  .refused { color: var(--color-warning); }
  .draft { color: var(--ink-2); font-style: italic; }
  .qc-sheet { will-change: transform; }
</style>
