<script lang="ts">
  // The conversation sheet (docs/SPEC-QUADRO-VIVO.md §10.5, SPEC-KEYMAP
  // §4.12 `comments`): it rises from the conversation line over the bottom
  // of the note column. Level 1 lists the open threads (newest activity
  // first, then the resolved ones on demand); level 2 is one thread with its
  // actions once at the end. The composer exists only while composing; its
  // draft is kept per device (lib/conv-local.ts). Every write is one
  // `comment.*` op through the executor (lib/projects2/comments-client.ts).
  import { onMount, tick, untrack } from 'svelte';
  import { parseComments, type Comment } from '../../lib/ops/comments.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { commentOp, retryPendingComment, type PendingComment } from '../../lib/projects2/comments-client.ts';
  import { draftOf, dropPending, pendingIn, pendingOf, saveDraft, wipes } from '../../lib/conv-local.ts';
  import { going, stuck } from '../../lib/send-waiting.ts';
  import { ulid } from '../../lib/ops-wire.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { when as whenIn } from '../../lib/book-time.ts';
  import { offerUndo, undoChangeset } from '../../lib/headless-undo.ts';
  import { NavKeymap } from '../../lib/nav/nav-keys.ts';
  import { bookMembers } from '../../lib/props/sources.ts';
  import { fuzzyScore } from '../../lib/links.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { keyLabel } from '../../lib/platform.ts';
  import { animate, DURATION, motionAllowed, refuseShake } from '../../lib/motion.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { maybeWorkspace } from '../../views/vault/context.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import { commandLabel } from '../../lib/i18n/catalog/commands.ts';
  import tn from '../../lib/i18n/catalog/quiet.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  interface Props {
    vaultID: string;
    noteID: string;
    body: string;
    me: string;
    readOnly: boolean;
    /** Where drafts live (server + account; null: memory only). */
    scope: string | null;
    /** The book's zone (comment times are book wall clocks). */
    tz: string;
    /** Bumped by the line when Pendente changes (a flush). */
    rev?: number;
    /** A link clicked in a comment (the host's router). */
    onlink?: (href: string, e: MouseEvent) => void;
    /** Open with the composer (`C`, `c`). */
    compose?: boolean;
    /** The tallest the sheet may be (px); `full`: it takes that height. */
    max: number;
    full?: boolean;
    onclose: () => void;
    onchanged?: () => void;
    /** The composer took / left the keyboard. */
    oncomposing?: (on: boolean) => void;
  }
  const { vaultID, noteID, body, me, readOnly, scope, tz, rev = 0, onlink, compose = false, max, full = false, onclose, onchanged, oncomposing }: Props = $props();

  const ws = maybeWorkspace();
  const parsed = $derived(parseComments(body));
  const byId = $derived(new Map(parsed.comments.filter((c) => c.id && !c.malformed).map((c) => [c.id!, c])));
  interface Thread {
    root: string;
    ids: string[];
    resolved: boolean;
    missing: boolean;
    last: string;
  }
  const threads = $derived(
    parsed.threads.map((t): Thread => {
      const ids = [t.root, ...t.replies].filter((id) => byId.has(id));
      return { root: t.root, ids, resolved: t.resolved, missing: !!t.root_missing, last: ids.map((id) => byId.get(id)?.at ?? '').sort().pop() ?? '' };
    }),
  );
  const open = $derived(threads.filter((t) => !t.resolved).sort((a, b) => (b.last > a.last ? 1 : b.last < a.last ? -1 : 0)));
  const done = $derived(threads.filter((t) => t.resolved));
  let showResolved = $state(false);
  type Row = { kind: 'thread'; t: Thread } | { kind: 'resolved'; n: number };
  const rows = $derived<Row[]>([...open.map((t) => ({ kind: 'thread' as const, t })), ...(done.length ? [{ kind: 'resolved' as const, n: done.length }] : []), ...(showResolved ? done.map((t) => ({ kind: 'thread' as const, t })) : [])]);
  let bump = $state(0);
  const pend = $derived.by(() => (void rev, void bump, pendingOf(scope, vaultID, noteID).filter((p) => p.key !== sending?.key)));

  // A refused comment stays here with its reason. A reply whose thread is
  // gone, and one of another note (it may be gone too), show in the list.
  const alone = (p: PendingComment): boolean => !p.args.re || !threads.some((t) => t.root === p.args.re);
  const elsewhere = $derived.by(() => (void rev, void bump, scope == null ? [] : pendingIn(scope, vaultID).filter((p) => p.error && p.note !== noteID)));
  async function retry(p: PendingComment, note: string): Promise<void> {
    await retryPendingComment(vaultID, note, p.key);
    bump++;
    refocus();
  }
  function discard(p: PendingComment, note: string): void {
    dropPending(scope, vaultID, note, p.key);
    bump++;
    refocus();
  }
  async function copy(p: PendingComment): Promise<void> {
    try {
      await navigator.clipboard.writeText(p.args.body);
      toasts.push(tq.comments.copied, 'info');
    } catch {
      toasts.push(tq.comments.notCopied, 'warn');
    }
  }
  /** The button that had the focus may be gone: the sheet takes it back. */
  function refocus(): void {
    void tick().then(() => {
      if (el?.isConnected && (!document.activeElement || document.activeElement === document.body)) el.focus({ preventScroll: true });
    });
  }

  // ---- levels and the cursor ------------------------------------------------
  let level = $state<string | null>(null);
  const thread = $derived(level ? (threads.find((t) => t.root === level) ?? null) : null);
  let cur = $state(0);
  let raw = $state(false);
  let help = $state(false);
  let el = $state<HTMLElement | null>(null);
  let bodyEl = $state<HTMLElement | null>(null);

  /** A level change swaps at once; the incoming level slides 8 px from its
   *  side on snappy with a fade (Reduce Motion: a 100 ms dissolve). */
  function enter(dx: number): void {
    void tick().then(() => {
      if (!bodyEl) return;
      if (!motionAllowed()) return void bodyEl.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 100 });
      animate(bodyEl, [{ transform: `translateX(${dx}px)` }, { transform: 'none' }]);
      animate(bodyEl, [{ opacity: 0 }, { opacity: 1 }], DURATION.fade, 'linear');
    });
  }
  function into(root: string): void {
    level = root;
    enter(8);
  }
  function back(): void {
    if (!level) return;
    level = null;
    enter(-8);
  }
  function move(d: number): void {
    if (level) {
      // In a thread, j / k step to the next / previous thread of the list.
      const list = rows.flatMap((r) => (r.kind === 'thread' ? [r.t.root] : []));
      const i = list.indexOf(level) + d;
      if (i >= 0 && i < list.length) {
        level = list[i];
        cur = rows.findIndex((r) => r.kind === 'thread' && r.t.root === level);
        enter(d * 8);
      }
      return;
    }
    cur = Math.max(0, Math.min(rows.length - 1, cur + d));
    void tick().then(() => el?.querySelector('.cs-row.cur')?.scrollIntoView?.({ block: 'nearest' }));
  }
  function expand(i = cur): void {
    const r = rows[i];
    if (!r) return;
    cur = i;
    if (r.kind === 'resolved') showResolved = !showResolved;
    else into(r.t.root);
  }
  // A resolve (or a remote change) can shorten the list: the cursor stays on it.
  $effect(() => {
    if (cur > rows.length - 1) cur = Math.max(0, rows.length - 1);
  });
  const target = (): Thread | null => thread ?? (rows[cur]?.kind === 'thread' ? (rows[cur] as { t: Thread }).t : null);

  // ---- writes ---------------------------------------------------------------------
  let lastCs: string | null = null;
  let fresh = $state<string | null>(null);
  async function resolve(t: Thread | null): Promise<void> {
    if (!t) return;
    if (readOnly) return void toasts.push(tq.comments.readOnly, 'warn');
    const r = await commentOp(vaultID, noteID, t.resolved ? 'comment.reopen' : 'comment.resolve', { id: t.root });
    if (!r.ok) return void toasts.push(r.message ?? tq.comments.failed, 'warn');
    lastCs = r.changeset ?? null;
    offerUndo(vaultID, r.changeset, t.resolved ? tq.comments.reopened : tq.comments.resolved, onchanged);
    onchanged?.();
  }
  function undo(): void {
    if (lastCs) void undoChangeset(vaultID, lastCs, onchanged);
    lastCs = null;
  }

  // ---- the composer ---------------------------------------------------------------
  // The book may pass to another account while this is open: the text stays
  // with the one it was begun with (the line opens a new sheet for the other).
  const own = untrack(() => ({ scope, vaultID, noteID, wipes: wipes(scope, vaultID) }));
  const initial = draftOf(own.scope, own.vaultID, own.noteID);
  let composing = $state(false);
  let text = $state(initial.text);
  let re = $state<string | null>(initial.re);
  let ta = $state<HTMLTextAreaElement | null>(null);
  let box = $state<HTMLElement | null>(null);
  /** On its way: from here on its text is the waiting comment's, not the
   *  draft's (closed and opened again, it shows as being sent). */
  let sending = $state<{ key: string; t: string; re: string | null } | null>(null);
  let alive = true;
  const sendKey = keyLabel('⌘⏎');

  function startCompose(reTo: string | null): void {
    if (readOnly) return void toasts.push(tq.comments.readOnly, 'warn');
    re = reTo;
    composing = true;
    oncomposing?.(true);
    void tick().then(() => {
      ta?.focus();
      ta?.setSelectionRange(text.length, text.length);
    });
  }
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  function persist(now = false): void {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    if (now) {
      // Wiped while this was open (the session ended): it stays wiped.
      if (own.wipes !== wipes(own.scope, own.vaultID)) return;
      const s = sending;
      const gone = s && text.trim() === s.t && re === s.re && pendingOf(own.scope, own.vaultID, own.noteID).some((p) => p.key === s.key);
      saveDraft(own.scope, own.vaultID, own.noteID, gone ? { text: '', re: null } : { text, re });
    } else saveTimer = setTimeout(() => persist(true), 300);
  }
  /** `C` / `c` while the sheet is open: the composer (a reply in a thread). */
  export function startComposer(): void {
    startCompose(thread?.root ?? null);
  }
  /** Esc: the draft stays and the sheet keeps its level. */
  function leave(): void {
    persist(true);
    mention = null;
    composing = false;
    oncomposing?.(false);
    void tick().then(() => el?.focus({ preventScroll: true }));
  }
  async function send(): Promise<void> {
    const t = text.trim();
    if (!t) return refuseShake(box);
    if (readOnly || sending) return;
    const to = re;
    sending = { key: ulid(), t, re: to };
    const answer = commentOp(vaultID, noteID, re ? 'comment.reply' : 'comment.add', re ? { re, body: t } : { body: t }, sending.key, () => alive);
    persist(true);
    const r = await answer;
    sending = null;
    if (!r.ok && !r.pending) {
      toasts.push(r.message ?? tq.comments.failed, 'warn');
      if (alive) persist(true);
      return;
    }
    if (!alive) {
      // The draft may be another sheet's by now.
      const d = draftOf(own.scope, own.vaultID, own.noteID);
      if (d.text.trim() === t && d.re === to) saveDraft(own.scope, own.vaultID, own.noteID, { text: '', re: null });
      return;
    }
    // Typed on while it was going: that is another comment.
    if (text.trim() === t && re === to) {
      text = '';
      re = null;
      persist(true);
      leave();
    }
    if (r.ok) {
      lastCs = r.changeset ?? null;
      fresh = (r.result as { id?: string } | null)?.id ?? null;
      if (to || fresh) level = to ?? fresh;
      onchanged?.();
    } else {
      bump++;
      toasts.push(r.tabOnly ? tq.comments.tabOnly : tq.comments.pending, r.tabOnly ? 'warn' : 'info');
    }
  }
  // A sent comment gets the remote-edit flash once it is in the text.
  $effect(() => {
    if (!fresh || !byId.has(fresh)) return;
    const id = fresh;
    fresh = null;
    void tick().then(() => {
      const m = el?.querySelector<HTMLElement>(`[data-cid="${CSS.escape(id)}"]`);
      m?.scrollIntoView?.({ block: 'nearest' });
      animate(m, [{ backgroundColor: 'color-mix(in oklch, var(--accent) 24%, transparent)' }, { backgroundColor: 'transparent' }], DURATION.flash, 'ease-out');
    });
  });

  // ---- mentions -------------------------------------------------------------------
  let members: { username: string; name: string }[] = [];
  let mention = $state<{ q: string; at: number; cur: number } | null>(null);
  const options = $derived.by(() => {
    if (!mention) return [];
    const q = mention.q;
    return members
      .map((m) => ({ m, s: fuzzyScore(q, `${m.username} ${m.name}`) }))
      .filter((x) => x.s != null)
      .sort((a, b) => b.s! - a.s!)
      .slice(0, 8)
      .map((x) => x.m);
  });
  async function oninput(): Promise<void> {
    // Typed with the account back: a draft again.
    if (scope === own.scope && !books.isGone(own.vaultID)) own.wipes = wipes(own.scope, own.vaultID);
    persist();
    const caret = ta?.selectionStart ?? text.length;
    const m = /(^|\s)@([\w.-]*)$/.exec(text.slice(0, caret));
    if (!m) return void (mention = null);
    if (!members.length) members = await bookMembers(vaultID);
    mention = { q: m[2], at: caret - m[2].length, cur: 0 };
  }
  function pick(u: string): void {
    if (!mention) return;
    const end = ta?.selectionStart ?? text.length;
    text = text.slice(0, mention.at) + u + ' ' + text.slice(end);
    const pos = mention.at + u.length + 1;
    mention = null;
    persist();
    void tick().then(() => ta?.setSelectionRange(pos, pos));
  }

  // ---- keys -----------------------------------------------------------------------
  const nk = new NavKeymap();
  function composerKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (mention && options.length) {
      const n = options.length;
      const k = e.key;
      const down = k === 'ArrowDown' || (e.ctrlKey && k === 'n');
      const up = k === 'ArrowUp' || (e.ctrlKey && k === 'p');
      if (down || up) mention.cur = (mention.cur + (down ? 1 : n - 1)) % n;
      else if ((k === 'Tab' || k === 'Enter') && !e.metaKey && !e.ctrlKey) pick(options[mention.cur].username);
      else if (k === 'Escape') mention = null;
      else return;
      return void e.preventDefault();
    }
    if (e.key === 'Tab') return void e.preventDefault(); // the keyboard stays in the composer
    const r = nk.feed(e, 'comments', { composer: true });
    if (!r) return;
    e.preventDefault();
    if (r.command === 'comment.send') void send();
    else if (r.command === 'comment.compose.leave') leave();
  }
  /** One cursor: a click on a button never takes the focus from the sheet
   *  or the composer; a link in a comment goes to the host's router. */
  function onmousedown(e: MouseEvent): void {
    if ((e.target as Element).closest('button, [role="option"]')) e.preventDefault();
  }
  function onclick(e: MouseEvent): void {
    const a = (e.target as Element).closest<HTMLAnchorElement>('.mb a[href]');
    if (!a || !onlink) return;
    e.preventDefault();
    onlink(a.getAttribute('href') ?? '', e);
  }
  function onkeydown(e: KeyboardEvent): void {
    if ((e.target as HTMLElement).closest('textarea')) return;
    if (e.key !== 'Tab') e.stopPropagation();
    const r = nk.feed(e, 'comments', { composer: false });
    if (!r) return;
    e.preventDefault();
    switch (r.command) {
      case 'cursor.down':
        return move(1);
      case 'cursor.up':
        return move(-1);
      case 'cursor.top':
        return level ? undefined : void (cur = 0);
      case 'cursor.bottom':
        return level ? undefined : void (cur = rows.length - 1);
      case 'comment.expand':
        return level ? undefined : expand();
      case 'comment.back':
        return back();
      case 'comment.resolve.toggle':
        return void resolve(target());
      case 'comment.reply': {
        const t = target();
        return t ? startCompose(t.root) : undefined;
      }
      case 'comment.new':
        return startCompose(null);
      case 'history.undo':
        return undo();
      case 'hints.start':
        return ws?.cmd.openHints(() => el, false);
      case 'help.open':
        return void (help = !help);
      case 'comment.sheet.close':
      case 'comment.sheet.toggle':
        return onclose();
    }
  }

  // ---- verified (from the server's ledger, comment.list; bound books) -------------
  let unverified = $state<ReadonlySet<string>>(new Set());
  onMount(() => {
    if (untrack(() => compose)) startCompose(re);
    else void tick().then(() => el?.focus({ preventScroll: true }));
    void commentOp(vaultID, noteID, 'comment.list', {}).then((r) => {
      const ts = r.ok ? ((r.result as { threads?: { comments?: { id: string; verified?: boolean }[] }[] } | null)?.threads ?? []) : [];
      unverified = new Set(ts.flatMap((t) => t.comments ?? []).filter((c) => c.verified === false).map((c) => c.id));
    });
    const save = () => persist(true);
    const vis = () => document.visibilityState === 'hidden' && save();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', save);
    return () => {
      alive = false;
      if (saveTimer) save();
      if (composing) oncomposing?.(false);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', save);
    };
  });

  // Mentions (`@user`) highlighted in rendered bodies (a text-node pass).
  function mentions(node: HTMLElement): void {
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const hits: Text[] = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/(^|\s)@[\w.-]+/.test(n.nodeValue ?? '') && !n.parentElement?.closest('code, a')) hits.push(n as Text);
    for (const t of hits) {
      const frag = document.createDocumentFragment();
      for (const p of (t.nodeValue ?? '').split(/((?:^|\s)@[\w.-]+)/)) {
        const m = /^(\s?)(@[\w.-]+)$/.exec(p);
        if (!m) {
          if (p) frag.append(p);
          continue;
        }
        if (m[1]) frag.append(m[1]);
        const s = document.createElement('span');
        s.className = 'mention';
        s.textContent = m[2];
        frag.append(s);
      }
      t.replaceWith(frag);
    }
  }

  /** A thread's first line, without its block marker (`## `, `- `, `> `). */
  const excerpt = (b = ''): string => (b.split('\n').find((l) => l.trim()) ?? '').replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+/, '');
  const when = (at = ''): string => whenIn(at, tz);
  const disc = (c: Comment | undefined): string => (c?.agent ? '✦' : (c?.author ?? '?').slice(0, 1).toUpperCase());
  const rawText = $derived(parsed.comments.map((c) => body.split('\n').slice(c.line - 1, c.end_line).join('\n')).join('\n\n'));
  const legend = $derived(
    composing
      ? { mode: tn.keys.composerMode, items: [{ keys: sendKey, label: commandLabel('comment.send') }, { keys: 'Esc', label: commandLabel('comment.compose.leave') }] }
      : { mode: tn.keys.mode, items: [{ keys: 'j k', label: commandLabel('cursor.down') }, { keys: level ? 'h' : '⏎', label: level ? tn.keys.back : tn.keys.open }, { keys: 'r', label: commandLabel('comment.reply') }, { keys: 'x', label: commandLabel('comment.resolve.toggle') }, { keys: 'C', label: commandLabel('comment.new') }, { keys: '?', label: commandLabel('help.open') }, { keys: 'Esc', label: commandLabel('comment.sheet.close') }] },
  );
  const HELP = [
    ['j k · g g G', 'cursor.down'],
    ['⏎ l', 'comment.expand'],
    ['h ⌫', 'comment.back'],
    ['x', 'comment.resolve.toggle'],
    ['r', 'comment.reply'],
    ['C', 'comment.new'],
    ['u', 'history.undo'],
    ['f', 'hints.start'],
    ['␣ v c · Esc', 'comment.sheet.close'],
  ] as const;
</script>

{#snippet refusedRow(p: PendingComment, note: string)}
  <div class="msg" data-testid="conv-refused">
    <span class="av" aria-hidden="true">{me.slice(0, 1).toUpperCase()}</span>
    <div>
      <div class="mh"><b>@{me}</b><span class="unver">{p.maybe ? tn.sheet.maybe : p.error ? tn.sheet.refused : tn.sheet.pending}</span>{#if note !== noteID} · {tn.sheet.elsewhere}{/if}</div>
      <div class="mb txt">{p.args.body}</div>
      <div class="mh">{p.error ?? tq.comments.stuck}</div>
      <!-- Enter and Space belong to the button here, not to the sheet's list. -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="acts" onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && e.stopPropagation()}>
        {#if !readOnly}<button type="button" class="lk" onclick={() => void retry(p, note)} data-testid="conv-retry">{tn.sheet.retry}</button>{/if}
        <button type="button" class="lk" onclick={() => void copy(p)} data-testid="conv-copy">{tn.sheet.copy}</button>
        <button type="button" class="lk" onclick={() => discard(p, note)} data-testid="conv-discard">{tn.sheet.discard}</button>
      </div>
    </div>
  </div>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section class="cs" class:full class:kb={!composing} bind:this={el} style="max-height: {max}px{full ? `; height: ${max}px` : ''}" tabindex="0" aria-label={tn.sheet.title} data-testid="conv-sheet" data-hint-layer {onkeydown} {onmousedown} {onclick} use:legendWhileFocused={legend}>
  <header class="cs-h">
    {#if thread}
      <button type="button" class="lk" onclick={back} title="h" data-testid="conv-back">{tn.sheet.back}</button>
    {:else}
      <b>{tn.sheet.title}</b>
    {/if}
    <span class="sp"></span>
    {#if !thread && parsed.comments.length}<button type="button" class="lk" onclick={() => (raw = !raw)}>{raw ? tn.sheet.threads : tn.sheet.raw}</button>{/if}
    <button type="button" class="lk x" onclick={onclose} title={tn.sheet.close} aria-label={tn.sheet.close} data-testid="conv-close">×</button>
  </header>
  {#if readOnly}<p class="cs-ro" data-testid="conv-readonly">{tn.sheet.readOnly}</p>{/if}
  {#if help}
    <dl class="cs-help" data-testid="conv-help">{#each HELP as [k, id] (id)}<dt><kbd>{k}</kbd></dt><dd>{commandLabel(id)}</dd>{/each}</dl>
  {/if}
  <div class="cs-b" bind:this={bodyEl}>
    {#if raw}
      <pre class="cs-raw">{rawText}</pre>
    {:else if thread}
      {#each thread.ids as id (id)}
        {@const c = byId.get(id)}
        <div class="msg" data-cid={id}>
          <span class="av" class:agent={c?.agent} aria-hidden="true">{disc(c)}</span>
          <div>
            <div class="mh"><b>@{c?.author}</b>{#if c?.agent}<span class="badge">{tn.sheet.agent}</span>{/if}{#if unverified.has(id)}<span class="unver" title={tn.sheet.unverifiedTitle}>{tn.sheet.unverified}</span>{/if} · {when(c?.at)}{#if c?.edited} · {tn.sheet.edited}{/if}</div>
            <div class="mb lumi-prose" use:mentions>{@html renderMarkdown(c?.body ?? '')}</div>
          </div>
        </div>
      {/each}
      {#if thread.missing}<p class="cs-empty">{tn.sheet.removedRoot}</p>{/if}
      {#each pend.filter((p) => p.args.re === thread.root) as p (p.key)}
        {#if p.error || stuck(p)}{@render refusedRow(p, noteID)}{:else}<div class="msg pending"><span class="av" aria-hidden="true">{me.slice(0, 1).toUpperCase()}</span><div><div class="mh"><b>@{me}</b><span class="badge">{going.has(p.key) ? tn.sheet.sending : tn.sheet.pending}</span></div><div class="mb">{p.args.body}</div></div></div>{/if}
      {/each}
      {#if !readOnly}
        <div class="acts">
          <button type="button" class="lk" onclick={() => startCompose(thread.root)} data-testid="conv-reply"><kbd>r</kbd>{tn.sheet.reply}</button>
          <button type="button" class="lk" onclick={() => void resolve(thread)} data-testid="conv-resolve"><kbd>x</kbd>{thread.resolved ? tn.sheet.reopen : tn.sheet.resolve}</button>
        </div>
      {/if}
    {:else}
      {#if !rows.length && !pend.length && !elsewhere.length}<p class="cs-empty" data-testid="conv-empty">{tn.sheet.empty}</p>{/if}
      {#each rows as r, i (r.kind === 'thread' ? r.t.root : 'resolved')}
        {#if r.kind === 'resolved'}
          <button type="button" class="cs-row meta" class:cur={!composing && cur === i} onclick={() => expand(i)} aria-expanded={showResolved}>{showResolved ? '▾' : '▸'} {plural(tn.conv.resolved, r.n)}</button>
        {:else}
          {@const c = byId.get(r.t.root) ?? byId.get(r.t.ids[0])}
          {@const n = r.t.ids.length - 1}
          <button type="button" class="cs-row" class:cur={!composing && cur === i} class:res={r.t.resolved} onclick={() => expand(i)} data-testid="conv-thread">
            <span class="av sm" class:agent={c?.agent} aria-hidden="true">{r.t.resolved ? '✓' : disc(c)}</span>
            <span class="who">@{c?.author}</span>
            <span class="ex">{excerpt(c?.body)}</span>
            <span class="n">{n ? fmt(tn.sheet.replies, { n, when: when(r.t.last) }) : when(r.t.last)}</span>
          </button>
        {/if}
      {/each}
      {#each pend.filter(alone) as p (p.key)}
        {#if p.error || stuck(p)}{@render refusedRow(p, noteID)}{:else}<div class="cs-row pending"><span class="av sm" aria-hidden="true">{me.slice(0, 1).toUpperCase()}</span><span class="who">@{me}</span><span class="ex">{p.args.body}</span><span class="n">{going.has(p.key) ? tn.sheet.sending : tn.sheet.pending}</span></div>{/if}
      {/each}
      {#each elsewhere as p (p.key)}{@render refusedRow(p, p.note)}{/each}
    {/if}
  </div>
  {#if composing}
    <div class="composer" bind:this={box}>
      <div class="as">
        {#if re}{fmt(tn.composer.replying, { author: byId.get(re)?.author ?? '?' })}<button type="button" class="lk" onclick={() => (re = null)} title={tn.composer.toNew} aria-label={tn.composer.toNew}>×</button>
        {:else}{fmt(tn.composer.newThread, { user: me || '?' })}{/if}
      </div>
      <div class="tawrap">
        <textarea bind:this={ta} bind:value={text} rows="1" placeholder={fmt(tn.composer.placeholder, { send: sendKey })} aria-label={tn.composer.send} oninput={() => void oninput()} onkeydown={composerKey} onblur={() => persist(true)} data-testid="conv-composer"></textarea>
        {#if mention && options.length}
          <div class="mentions" role="listbox" aria-label={tn.composer.members}>
            {#each options as m, i (m.username)}
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <div class="opt" class:cur={i === mention.cur} role="option" tabindex="-1" aria-selected={i === mention.cur} onmousedown={(e) => { e.preventDefault(); pick(m.username); }}><b>@{m.username}</b> <span>{m.name}</span></div>
            {/each}
          </div>
        {/if}
      </div>
      <div class="row"><span>{fmt(tn.composer.keys, { send: sendKey })}</span><button type="button" class="send" onmousedown={(e) => e.preventDefault()} onclick={() => void send()} data-testid="conv-send">{tn.composer.send}</button></div>
    </div>
  {/if}
</section>

<style>
  .cs { display: flex; flex-direction: column; min-height: 120px; box-sizing: border-box; background: var(--qc-bg, var(--color-background)); border-top: 1px solid var(--hairline); outline: none; font-size: 13px; color: var(--ink-2); }
  .cs.full { min-height: 0; }
  .cs:focus-visible { box-shadow: inset 0 1px 0 var(--accent); }
  .cs-h { flex: none; display: flex; align-items: center; gap: 12px; padding: 8px 16px 4px; font-size: 12.5px; color: var(--ink-3); }
  .cs-h b { color: var(--ink-2); font-weight: 500; }
  .sp { flex: 1; }
  .lk { all: unset; cursor: pointer; color: var(--ink-3); }
  .lk:hover, .lk:focus-visible { color: var(--accent); }
  .lk.x { font-size: 15px; line-height: 1; padding: 0 2px; }
  .cs-b { flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 0 10px 10px; }
  .cs-ro { margin: 0; padding: 0 16px 6px; font-size: 12px; color: var(--ink-3); }
  .cs-empty { margin: 0; padding: 8px 6px; font-size: 13px; color: var(--ink-3); }
  .cs-row { all: unset; box-sizing: border-box; cursor: pointer; display: grid; grid-template-columns: 18px auto minmax(0, 1fr) auto; gap: 8px; align-items: center; width: 100%; min-height: 30px; padding: 4px 6px; border-radius: 6px; color: var(--ink-2); }
  .cs-row:hover { background: var(--surface-2); }
  .cs-row.cur { background: var(--accent-wash); }
  .cs-row.res, .cs-row.pending, .msg.pending { opacity: 0.6; }
  .cs-row.meta { grid-template-columns: 1fr; color: var(--ink-3); font-size: 12.5px; }
  .who { color: var(--ink-1, var(--color-text)); font-size: 12.5px; white-space: nowrap; }
  .ex { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .n { color: var(--ink-3); font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .av { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font: 600 10.5px var(--font-ui); color: var(--surface-0); background: var(--accent); flex: none; }
  .av.sm { width: 18px; height: 18px; font-size: 9.5px; }
  .av.agent { background: var(--color-secondary, var(--accent)); }
  .cs-row.res .av { background: none; color: var(--ok); }
  .msg { display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 10px; padding: 6px; border-radius: 6px; }
  .mh { font-size: 12px; color: var(--ink-3); }
  .mh b { color: var(--ink-1, var(--color-text)); font-weight: 500; }
  .mb { font-size: 13.5px; line-height: 1.55; color: var(--ink-1, var(--color-text)); margin-top: 2px; overflow-wrap: anywhere; }
  .mb :global(:is(p, ul, ol, pre, blockquote)) { margin: 0.25em 0 0.45em; }
  .mb :global(:is(h1, h2, h3, h4, h5, h6)) { font-size: 1.06em; margin: 0.35em 0 0.3em; border: 0; padding: 0; }
  .mb :global(.mention) { color: var(--accent); }
  .mb.txt { white-space: pre-wrap; }
  .badge { font-size: 10.5px; color: var(--color-secondary, var(--accent)); margin-left: 6px; }
  .unver { font-size: 10.5px; color: var(--color-warning); margin-left: 6px; }
  .acts { display: flex; justify-content: flex-end; gap: 16px; padding: 2px 6px 6px; font-size: 12px; }
  kbd { display: none; margin-right: 4px; font: 10.5px var(--font-mono); color: var(--ink-3); }
  .cs:focus-within.kb .acts kbd { display: inline; }
  .cs-raw { margin: 0 6px; font: 12px/1.55 var(--font-mono); color: var(--ink-2); white-space: pre-wrap; overflow-wrap: anywhere; }
  .cs-help { display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; margin: 0; padding: 2px 16px 8px; font-size: 12px; color: var(--ink-2); }
  .cs-help dt kbd { display: inline; margin: 0; }
  .cs-help dd { margin: 0; }
  .composer { flex: none; border-top: 1px solid var(--hairline); padding: 8px 16px 10px; display: grid; gap: 6px; }
  .as { font-size: 12px; color: var(--ink-3); display: flex; gap: 6px; align-items: center; }
  .tawrap { position: relative; }
  textarea { width: 100%; box-sizing: border-box; display: block; field-sizing: content; min-height: 34px; max-height: calc(8 * 21px + 14px); font: 13.5px/21px var(--font-ui); color: var(--ink-1, var(--color-text)); background: var(--surface-0); border: 1px solid var(--hairline); border-radius: 6px; padding: 6px 8px; resize: none; outline: none; overflow: auto; }
  textarea:focus { border-color: var(--accent); }
  .row { display: flex; justify-content: flex-end; gap: 12px; align-items: center; font-size: 11.5px; color: var(--ink-3); }
  .row span { flex: 1; }
  .send { all: unset; cursor: pointer; color: var(--accent); font-weight: 600; font-size: 12.5px; padding: 2px 4px; }
  .mentions { position: absolute; left: 8px; bottom: calc(100% + 4px); min-width: 220px; z-index: 5; display: grid; padding: 4px; border-radius: 8px; border: 1px solid var(--hairline); background: var(--surface-2); }
  .opt { padding: 4px 8px; border-radius: 5px; font-size: 13px; color: var(--ink-3); cursor: pointer; }
  .opt b { color: var(--ink-1, var(--color-text)); font-weight: 500; }
  .opt.cur { background: var(--accent-wash); }
</style>
