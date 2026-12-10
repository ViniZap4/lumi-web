<script lang="ts">
  // The panel's comments, GitHub-style at the end of the document
  // (SPEC-QUADRO-VIVO §10, §11, LUMI-271): threads (avatar, @autor, relative
  // time, agent badge, markdown body, replies indented, a resolved thread
  // folded to one line), "ver no arquivo", an empty state, and the composer
  // at the bottom (⌘⏎ / Ctrl-⏎ sends, Esc leaves keeping the draft). Each
  // thread is one panel row (`data-prow="comment"`); the panel feeds the
  // row-scoped commands through `run`.
  import { onMount, tick, untrack } from 'svelte';
  import { parseComments, type Comment } from '../../lib/ops/comments.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { commentOp, draftOf, flushPendingComments, pendingFor, saveDraft } from '../../lib/projects2/comments-client.ts';
  import { offerUndo } from '../../lib/headless-undo.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { relTime } from '../../lib/reltime.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  interface Props {
    vaultID: string;
    noteID: string;
    body: string;
    me: string;
    readOnly: boolean;
    /** Bumped to focus the composer (`C`, `c`). */
    compose: number;
    /** The note changed (re-read it). */
    onchanged: () => void;
    /** The composer took / left the keyboard. */
    oncomposer: (on: boolean) => void;
  }
  const { vaultID, noteID, body, me, readOnly, compose, onchanged, oncomposer }: Props = $props();

  let ta = $state<HTMLTextAreaElement | null>(null);
  let draft = $state(untrack(() => draftOf(vaultID, noteID)));
  let replyTo = $state<string | null>(null);
  let expanded = $state<ReadonlySet<string>>(new Set());
  let raw = $state(false);
  let sending = $state(false);
  let pend = $state(untrack(() => pendingFor(vaultID, noteID)));
  let fresh = $state<string | null>(null);

  const parsed = $derived(parseComments(body));
  const byId = $derived(new Map(parsed.comments.filter((c) => c.id).map((c) => [c.id!, c])));
  const threads = $derived(parsed.threads);
  const totalComments = $derived(parsed.comments.filter((c) => !c.malformed).length);

  /** Row-scoped commands (E18); `root` is the thread under the cursor. */
  export function run(cmd: string, root: string | null): boolean {
    if (cmd === 'comment.new') return focusComposer(null), true;
    const th = root ? threads.find((t) => t.root === root) : null;
    if (!th) return false;
    if (cmd === 'comment.resolve.toggle') return void toggleResolve(th.root, th.resolved), true;
    if (cmd === 'comment.reply') return focusComposer(th.root), true;
    if (cmd === 'comment.expand') {
      const n = new Set(expanded);
      if (n.has(th.root)) n.delete(th.root);
      else n.add(th.root);
      expanded = n;
      return true;
    }
    return false;
  }

  async function toggleResolve(root: string, resolved: boolean): Promise<void> {
    if (readOnly) return void toasts.push(tq.comments.readOnly, 'warn');
    const r = await commentOp(vaultID, noteID, resolved ? 'comment.reopen' : 'comment.resolve', { id: root });
    if (r.ok) {
      offerUndo(vaultID, r.changeset, resolved ? tq.comments.reopened : tq.comments.resolved, onchanged);
      onchanged();
    } else toasts.push(r.message ?? tq.comments.failed, 'warn');
  }

  function focusComposer(re: string | null): void {
    if (readOnly) return void toasts.push(tq.comments.readOnly, 'warn');
    replyTo = re;
    void tick().then(() => {
      ta?.focus({ preventScroll: false });
      ta?.scrollIntoView?.({ block: 'nearest', behavior: motionAllowed() ? 'smooth' : 'auto' });
    });
  }

  async function send(): Promise<void> {
    const text = draft.trim();
    if (!text) return void toasts.push(tq.comments.empty, 'info');
    if (readOnly) return void toasts.push(tq.comments.readOnly, 'warn');
    if (sending) return;
    sending = true;
    const op = replyTo ? 'comment.reply' : 'comment.add';
    const args: Record<string, unknown> = replyTo ? { re: replyTo, body: text } : { body: text };
    const r = await commentOp(vaultID, noteID, op, args);
    sending = false;
    if (r.ok || (!r.ok && r.pending)) {
      draft = '';
      saveDraft(vaultID, noteID, '');
      replyTo = null;
    }
    if (r.ok) {
      fresh = ((r.result as { id?: string } | null)?.id ?? null) || null;
      toasts.push(tq.comments.added, 'info');
      onchanged();
    } else if (r.pending) {
      pend = pendingFor(vaultID, noteID);
      toasts.push(tq.comments.pending, 'info');
    } else toasts.push(r.message ?? tq.comments.failed, 'warn');
  }

  function composerKey(e: KeyboardEvent): void {
    // The composer swallows every key but the send chord and Esc.
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      void send();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      const host = ta?.closest<HTMLElement>('[data-testid="issue2-view"]');
      ta?.blur();
      host?.focus({ preventScroll: true });
      return;
    }
    e.stopPropagation();
  }

  let seenCompose = untrack(() => compose);
  $effect(() => {
    const n = compose;
    if (n !== seenCompose) {
      seenCompose = n;
      untrack(() => focusComposer(null));
    }
  });

  onMount(() => {
    const online = () => void flushPendingComments().then((n) => {
      pend = pendingFor(vaultID, noteID);
      if (n) onchanged();
    });
    window.addEventListener('online', online);
    if (navigator.onLine !== false && pend.length) online();
    return () => window.removeEventListener('online', online);
  });

  // Mentions (`@user`) highlighted in rendered bodies (a text-node pass).
  function mentions(node: HTMLElement): void {
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const hits: Text[] = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/(^|\s)@[A-Za-z0-9._-]+/.test(n.nodeValue ?? '') && !n.parentElement?.closest('code, a')) hits.push(n as Text);
    for (const t of hits) {
      const frag = document.createDocumentFragment();
      const parts = (t.nodeValue ?? '').split(/((?:^|\s)@[A-Za-z0-9._-]+)/);
      for (const p of parts) {
        const m = /^(\s?)(@[A-Za-z0-9._-]+)$/.exec(p);
        if (m) {
          if (m[1]) frag.append(m[1]);
          const s = document.createElement('span');
          s.className = 'mention';
          s.textContent = m[2];
          frag.append(s);
        } else if (p) frag.append(p);
      }
      t.replaceWith(frag);
    }
  }

  const whenOf = (c: Comment): string => (c.at ? relTime(c.at.replace(' ', 'T') + ':00') : '');
  const initial = (c: Comment): string => (c.author ?? '?').slice(0, 1).toUpperCase();
  const rawText = $derived(parsed.comments.map((c) => body.split('\n').slice(c.line - 1, c.end_line).join('\n')).join('\n\n'));
</script>

<section class="pc" aria-label={tq.panel.comments} data-testid="issue-comments">
  <h3 class="pc-h">
    <span>{tq.panel.comments}{#if totalComments}<span class="n">{totalComments}</span>{/if}</span>
    {#if totalComments}<button type="button" class="linkish" onclick={() => (raw = !raw)}>{raw ? tq.comments.conversation : tq.comments.raw}</button>{/if}
  </h3>
  {#if raw}
    <pre class="pc-raw">{rawText || tq.comments.none}</pre>
  {:else}
    {#if !threads.length && !pend.length}
      <p class="pc-empty" data-testid="comments-empty">{tq.panel.noComments}</p>
    {/if}
    <div class="pc-threads">
      {#each threads as th (th.root)}
        {@const root = byId.get(th.root)}
        <div class="cthread" class:resolved={th.resolved} data-prow="comment" data-prow-id="c:{th.root}" data-testid="comment-thread">
          {#if th.resolved && !expanded.has(th.root)}
            <button type="button" class="fold" onclick={() => (expanded = new Set([...expanded, th.root]))}>{fmt(tq.comments.resolvedFold, { author: root?.author ?? '?', text: (root?.body ?? '').replace(/\s+/g, ' ').slice(0, 48) + ((root?.body?.length ?? 0) > 48 ? '…' : ''), n: th.replies.length + 1 })}</button>
          {:else}
            {#each [th.root, ...th.replies] as id, k (id)}
              {@const c = byId.get(id)}
              {#if c}
                <div class="comment" class:reply={k > 0} class:fresh={fresh === id}>
                  <span class="avatar" class:agent={c.agent}>{c.agent ? '✦' : initial(c)}</span>
                  <div class="ccol">
                    <div class="chead"><b>@{c.author}</b>{#if c.agent}<span class="badge">{tq.comments.agent}</span>{/if}<span class="when">{whenOf(c)}</span></div>
                    <div class="cbody lumi-prose" use:mentions>{@html renderMarkdown(c.body ?? '')}</div>
                  </div>
                </div>
              {:else if k === 0 && th.root_missing}
                <p class="muted">{tq.comments.removedRoot}</p>
              {/if}
            {/each}
            <div class="cacts">
              <button type="button" onclick={() => focusComposer(th.root)}>{tq.comments.reply}</button>
              <button type="button" onclick={() => void toggleResolve(th.root, th.resolved)}>{th.resolved ? tq.comments.reopen : tq.comments.resolve}</button>
            </div>
          {/if}
        </div>
      {/each}
      {#each pend as pc (pc.key)}
        <div class="cthread pending"><div class="comment"><span class="avatar">{me.slice(0, 1).toUpperCase()}</span><div class="ccol"><div class="chead"><b>@{me}</b><span class="badge">{tq.comments.pending.split(':')[0]}</span></div><div class="cbody">{pc.args.body}</div></div></div></div>
      {/each}
    </div>
  {/if}

  {#if !readOnly}
    <div class="composer">
      {#if replyTo}
        <div class="replying">{fmt(tq.comments.replying, { author: byId.get(replyTo)?.author ?? '?' })}<button type="button" aria-label={tq.comments.cancelReply} title={tq.comments.cancelReply} onclick={() => (replyTo = null)}>×</button></div>
      {/if}
      <textarea
        bind:this={ta}
        bind:value={draft}
        rows="2"
        placeholder={tq.comments.placeholder}
        aria-label={tq.comments.send}
        oninput={() => saveDraft(vaultID, noteID, draft)}
        onkeydown={composerKey}
        onfocus={() => oncomposer(true)}
        onblur={() => oncomposer(false)}
        data-testid="comment-composer"
      ></textarea>
      <div class="crow"><span class="who">{fmt(tq.comments.as, { user: me || '?' })}</span><button type="button" class="send" disabled={sending} onclick={() => void send()}>{tq.comments.send}</button></div>
    </div>
  {/if}
</section>

<style>
  .pc { border-top: 1px solid var(--hairline-soft, var(--hairline)); padding-top: 8px; display: grid; gap: 8px; }
  .pc-h { display: flex; align-items: center; justify-content: space-between; margin: 0; font: 10.5px var(--font-mono); text-transform: uppercase; letter-spacing: var(--tracking-caps); color: var(--ink-3); font-weight: 500; }
  .pc-h .n { margin-left: 6px; padding: 0 5px; border-radius: 6px; background: var(--surface-2); color: var(--ink-2); }
  .linkish { all: unset; cursor: pointer; color: var(--accent); font: 10.5px var(--font-mono); text-transform: none; letter-spacing: 0; }
  .pc-empty { margin: 0; color: var(--ink-3); font-size: var(--text-xs); }
  .pc-threads { display: grid; gap: 10px; }
  .cthread { border: 1px solid var(--hairline); border-radius: 10px; padding: 9px 10px 5px; background: var(--surface-2, var(--surface-1)); }
  .cthread:global(.pd-cur) { border-color: color-mix(in oklch, var(--accent) 55%, var(--hairline)); box-shadow: 0 0 0 1px color-mix(in oklch, var(--accent) 30%, transparent); background: var(--surface-2, var(--surface-1)); }
  .cthread.resolved { padding: 0; background: none; border-style: dashed; }
  .cthread.pending { opacity: 0.7; border-style: dashed; }
  .fold { all: unset; box-sizing: border-box; width: 100%; cursor: pointer; color: var(--ink-3); font-size: var(--text-xs); padding: 8px 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fold:hover { color: var(--ink-2); }
  .comment { display: flex; gap: 9px; padding: 3px 0 6px; }
  .comment.reply { margin-left: 16px; padding-left: 12px; border-left: 2px solid var(--hairline); }
  .comment.fresh { animation: pc-cin 450ms var(--spring-glide, ease-out); }
  @keyframes pc-cin { from { opacity: 0; transform: translateY(6px); } }
  .avatar { flex: none; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font: 600 11px var(--font-ui); color: var(--surface-0); background: var(--color-accent, var(--accent)); }
  .avatar.agent { background: var(--color-secondary, var(--accent)); }
  .ccol { min-width: 0; flex: 1; }
  .chead { display: flex; gap: 7px; align-items: baseline; font-size: var(--text-xs); }
  .chead b { color: var(--ink-1); font-weight: 600; }
  .badge { font: 10px var(--font-mono); color: var(--color-secondary, var(--accent)); border: 1px solid color-mix(in oklch, var(--color-secondary, var(--accent)) 40%, var(--hairline)); border-radius: 4px; padding: 0 4px; }
  .when { color: var(--ink-3); font-size: 11px; margin-left: auto; white-space: nowrap; }
  .cbody { font-size: 13px; line-height: 1.5; color: var(--ink-2); margin-top: 2px; overflow-wrap: anywhere; }
  .cbody :global(p) { margin: 0 0 4px; }
  .cbody :global(.mention) { color: var(--accent); }
  .cacts { display: flex; gap: 12px; padding: 0 0 2px 31px; }
  .cacts button { all: unset; cursor: pointer; font-size: 11.5px; color: var(--ink-3); }
  .cacts button:hover, .cacts button:focus-visible { color: var(--accent); }
  .muted { color: var(--ink-3); font-size: var(--text-xs); margin: 0; }
  .pc-raw { font: 11px/1.55 var(--font-mono); color: var(--ink-2); background: var(--surface-2); border: 1px solid var(--hairline); border-radius: 8px; padding: 10px; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
  .composer { border: 1px solid var(--hairline); border-radius: 10px; background: var(--surface-0); padding: 8px; }
  .composer:focus-within { border-color: color-mix(in oklch, var(--accent) 55%, var(--hairline)); }
  .composer textarea { all: unset; box-sizing: border-box; display: block; width: 100%; min-height: 44px; resize: vertical; color: var(--ink-1); font: 13px/1.5 var(--font-ui); white-space: pre-wrap; }
  .crow { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; }
  .who { font: 10.5px var(--font-mono); color: var(--ink-3); }
  .send { all: unset; cursor: pointer; background: var(--accent); color: var(--surface-0); border-radius: 6px; padding: 3px 12px; font-size: 12px; font-weight: 600; }
  .send:disabled { opacity: 0.5; cursor: default; }
  .replying { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: var(--accent); margin-bottom: 4px; }
  .replying button { all: unset; cursor: pointer; color: var(--ink-3); font-size: 14px; padding: 0 4px; }
  :global([data-motion='reduce']) .comment.fresh { animation: none; }
</style>
