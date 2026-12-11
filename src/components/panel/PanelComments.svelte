<script lang="ts">
  // The panel's "Atividade": one GitHub-style timeline at the end of the
  // document (SPEC-QUADRO-VIVO §10, §11, LUMI-271/291). A thin rule runs
  // down the left and connects, in order, the trail's hops (a dot in the
  // stage's tone: "moveu para Revisão", "↺ voltou para Fazendo") and the
  // comment threads (the author's avatar on the rule, `@autor · há 2 h`,
  // the body rendered like a note, replies on the same rule with a smaller
  // avatar, a resolved thread folded to one line). "ver no arquivo", an
  // empty state, and the composer ending the timeline (⌘⏎ / Ctrl-⏎ sends,
  // Esc leaves keeping the draft; its expand button opens the panel full
  // screen with the composer tall). Each thread is one panel row
  // (`data-prow="comment"`); the panel feeds row commands through `run`.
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
  import { panel } from '../../lib/panel.svelte.ts';
  import { buildTimeline } from '../../lib/panel-timeline.ts';
  import { stageColor } from '../../lib/projects2/quadro.svelte.ts';
  import type { IssueStatus } from '../../lib/ops/core.ts';
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';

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
    /** The trail (§5) and the flow it reads (names, tones, returns). */
    trail?: unknown;
    reg?: IssueRegistry | null;
    flowList?: readonly IssueStatus[];
  }
  const { vaultID, noteID, body, me, readOnly, compose, onchanged, oncomposer, trail = undefined, reg = null, flowList = [] }: Props = $props();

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
  const timeline = $derived(buildTimeline(flowList, trail, threads.map((t) => ({ root: t.root, at: byId.get(t.root)?.at }))));
  const stageName = (id: string): string => reg?.status(id)?.name ?? id;
  const stageTone = (id: string): string => stageColor(reg?.status(id));
  let inComposer = $state(false);
  const tall = $derived(panel.zoomed && (inComposer || panel.composerTall));
  function expandComposer(): void {
    panel.composerFull();
    void tick().then(() => ta?.focus({ preventScroll: false }));
  }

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
      panel.composerTall = false;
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
  const whenAt = (at: string): string => (at ? relTime(at.replace(' ', 'T') + ':00') : '');
  const initial = (c: Comment): string => (c.author ?? '?').slice(0, 1).toUpperCase();
  const rawText = $derived(parsed.comments.map((c) => body.split('\n').slice(c.line - 1, c.end_line).join('\n')).join('\n\n'));
</script>

<section class="pc" aria-label={tq.panel.activity} data-testid="issue-comments">
  <h3 class="pc-h">
    <span>{tq.panel.activity}</span>
    {#if totalComments}<button type="button" class="linkish" onclick={() => (raw = !raw)}>{raw ? tq.comments.conversation : tq.comments.raw}</button>{/if}
  </h3>
  {#if raw}
    <pre class="pc-raw">{rawText || tq.comments.none}</pre>
  {:else}
    <ol class="tl">
      {#if timeline.before > 0}
        <li class="ev hop more"><span class="dot" aria-hidden="true"></span><span class="evt">{fmt(tq.panel.before, { n: timeline.before })}</span></li>
      {/if}
      {#each timeline.items as it, i (it.kind === 'hop' ? `h${i}` : it.root)}
        {#if it.kind === 'hop'}
          <li class="ev hop" style="--tone: {stageTone(it.to)}" data-testid="timeline-hop">
            <span class="dot" aria-hidden="true"></span>
            <span class="evt">{#if it.ret}<span class="ret" aria-hidden="true">↺</span>{/if}{it.first ? tq.timeline.created : it.ret ? tq.timeline.returned : tq.timeline.moved} <b>{stageName(it.to)}</b>{#if it.at}<span class="when">{' · '}{whenAt(it.at)}</span>{/if}</span>
          </li>
        {:else}
          {@const th = threads.find((x) => x.root === it.root)}
          {#if th}
            {@const root = byId.get(th.root)}
            {#if th.resolved && !expanded.has(th.root)}
              <li class="ev thread folded" data-prow="comment" data-prow-id="c:{th.root}" data-testid="comment-thread">
                <span class="dot ok" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="7" fill="currentColor" /><path d="m4.8 8.2 2.1 2.1 4.3-4.5" fill="none" stroke="var(--surface-1, var(--surface-0))" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
                <button type="button" class="fold" onclick={() => (expanded = new Set([...expanded, th.root]))}>{fmt(tq.comments.resolvedFold, { author: root?.author ?? '?', text: (root?.body ?? '').replace(/\s+/g, ' ').slice(0, 48) + ((root?.body?.length ?? 0) > 48 ? '…' : ''), n: th.replies.length + 1 }).replace(/^✓\s*/, '')}</button>
              </li>
            {:else}
              <li class="thread" class:resolved={th.resolved} data-prow="comment" data-prow-id="c:{th.root}" data-testid="comment-thread">
                {#each [th.root, ...th.replies] as id, k (id)}
                  {@const c = byId.get(id)}
                  {#if c}
                    <div class="cm" class:reply={k > 0} class:fresh={fresh === id}>
                      <span class="avatar" class:agent={c.agent} aria-hidden="true">{c.agent ? '✦' : initial(c)}</span>
                      <div class="chead"><b>@{c.author}</b>{#if k > 0}<span class="verb">{tq.timeline.replied}</span>{/if}{#if c.agent}<span class="badge">{tq.comments.agent}</span>{/if}{#if whenOf(c)}<span class="when">· {whenOf(c)}{#if c.edited} · {tq.timeline.edited}{/if}</span>{/if}</div>
                      <div class="cbody lumi-prose" use:mentions>{@html renderMarkdown(c.body ?? '')}</div>
                      <div class="cacts">
                        <button type="button" onclick={() => focusComposer(th.root)}>{tq.comments.reply}</button>
                        {#if k === 0}<button type="button" onclick={() => void toggleResolve(th.root, th.resolved)}>{th.resolved ? tq.comments.reopen : tq.comments.resolve}</button>{/if}
                      </div>
                    </div>
                  {:else if k === 0 && th.root_missing}
                    <p class="muted cm">{tq.comments.removedRoot}</p>
                  {/if}
                {/each}
              </li>
            {/if}
          {/if}
        {/if}
      {/each}
      {#each pend as pc (pc.key)}
        <li class="thread pending"><div class="cm"><span class="avatar" aria-hidden="true">{me.slice(0, 1).toUpperCase()}</span><div class="chead"><b>@{me}</b><span class="badge">{tq.comments.pending.split(':')[0]}</span></div><div class="cbody">{pc.args.body}</div></div></li>
      {/each}
      {#if !threads.length && !pend.length}
        <li class="ev empty"><span class="dot" aria-hidden="true"></span><span class="evt" data-testid="comments-empty">{tq.panel.noComments}</span></li>
      {/if}
      {#if !readOnly}
        <li class="cm composer-row">
          <span class="avatar" aria-hidden="true">{(me || '?').slice(0, 1).toUpperCase()}</span>
          <div class="composer" class:tall>
            {#if replyTo}
              <div class="replying">{fmt(tq.comments.replying, { author: byId.get(replyTo)?.author ?? '?' })}<button type="button" aria-label={tq.comments.cancelReply} title={tq.comments.cancelReply} onclick={() => (replyTo = null)}>×</button></div>
            {/if}
            <textarea
              bind:this={ta}
              bind:value={draft}
              rows="1"
              placeholder={tq.comments.placeholder}
              aria-label={tq.comments.send}
              oninput={() => saveDraft(vaultID, noteID, draft)}
              onkeydown={composerKey}
              onfocus={() => { inComposer = true; oncomposer(true); }}
              onblur={() => { inComposer = false; oncomposer(false); }}
              data-testid="comment-composer"
            ></textarea>
            {#if inComposer || draft || tall}
              <div class="crow">
                <span class="who">{fmt(tq.comments.as, { user: me || '?' })}</span>
                {#if !panel.zoomed}<button type="button" class="ic" onmousedown={(e) => e.preventDefault()} onclick={expandComposer} aria-label={tq.timeline.expand} title={tq.timeline.expand} data-testid="composer-expand"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.5 4.5M2.5 13.5 7 9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" /></svg></button>{/if}
                <button type="button" class="send" disabled={sending} onmousedown={(e) => e.preventDefault()} onclick={() => void send()}>{tq.comments.send}</button>
              </div>
            {/if}
          </div>
        </li>
      {/if}
    </ol>
  {/if}
</section>

<style>
  .pc { display: grid; gap: 6px; padding-top: 4px; }
  .pc-h { display: flex; align-items: baseline; justify-content: space-between; margin: 0 0 2px; font-size: 12.5px; font-weight: 500; color: var(--ink-3); }
  .linkish { all: unset; cursor: pointer; color: var(--ink-3); font-size: 12px; }
  .linkish:hover, .linkish:focus-visible { color: var(--accent); }
  /* The rule: a hairline at the avatars' centre, from the first event to the composer. */
  .tl { --rail: 11px; position: relative; list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
  .tl::before { content: ''; position: absolute; left: calc(var(--rail) - 0.5px); top: 10px; bottom: 14px; width: 1px; background: color-mix(in oklch, var(--ink-3) 40%, transparent); }
  .tl > li { position: relative; padding-left: 32px; border-radius: 6px; }
  .ev { min-height: 24px; display: flex; align-items: center; font-size: 13px; color: var(--ink-2); }
  .ev .dot { position: absolute; left: calc(var(--rail) - 4px); top: 50%; width: 8px; height: 8px; margin-top: -4px; border-radius: 50%; background: var(--tone, var(--ink-3)); box-shadow: 0 0 0 3px var(--surface-1, var(--surface-0)); }
  .ev.more .dot, .ev.empty .dot { background: color-mix(in oklch, var(--ink-3) 60%, transparent); }
  .ev.more .evt { font-style: italic; color: var(--ink-3); }
  .ev.empty .evt { color: var(--ink-3); font-size: 12.5px; }
  .ev .evt b { color: var(--ink-1); font-weight: 600; }
  .ev .ret { color: var(--color-warning); margin-right: 5px; }
  .ev .when, .chead .when { color: var(--ink-3); }
  .ev.folded .dot.ok { width: 16px; height: 16px; margin-top: -8px; left: calc(var(--rail) - 8px); background: none; color: var(--ok); box-shadow: 0 0 0 2px var(--surface-1, var(--surface-0)); border-radius: 50%; }
  .ev.folded .dot.ok svg { display: block; }
  .fold { all: unset; box-sizing: border-box; min-width: 0; flex: 1; cursor: pointer; color: var(--ink-3); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 2px 0; }
  .fold:hover, .fold:focus-visible { color: var(--ink-2); }
  .thread { display: grid; gap: 2px; padding-top: 4px; padding-bottom: 2px; }
  .thread.pending { opacity: 0.7; }
  .cm { position: relative; min-width: 0; padding: 2px 0 4px; }
  .thread > .cm { margin-left: 0; }
  .avatar { position: absolute; left: calc(-32px + var(--rail) - 11px); top: 0; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font: 600 11px var(--font-ui); color: var(--surface-0); background: var(--color-accent, var(--accent)); box-shadow: 0 0 0 3px var(--surface-1, var(--surface-0)); }
  .avatar.agent { background: var(--color-secondary, var(--accent)); }
  .cm.reply { margin-top: 4px; }
  .cm.reply .avatar { width: 18px; height: 18px; left: calc(-32px + var(--rail) - 9px); top: 1px; font-size: 9.5px; }
  .cm.fresh { animation: pc-cin 450ms var(--spring-glide, ease-out); }
  @keyframes pc-cin { from { opacity: 0; transform: translateY(6px); } }
  .chead { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; font-size: 12.5px; line-height: 22px; }
  .chead b { color: var(--ink-1); font-weight: 600; }
  .verb { color: var(--ink-3); }
  .badge { font-size: 11px; color: var(--color-secondary, var(--accent)); }
  .cbody { font-size: 13.5px; line-height: 1.55; color: var(--ink-1, var(--color-text)); overflow-wrap: anywhere; }
  .cbody :global(:is(p, ul, ol, pre, blockquote)) { margin: 0.25em 0 0.45em; }
  .cbody :global(:is(h1, h2, h3, h4, h5, h6)) { font-size: 1.08em; line-height: 1.3; margin: 0.35em 0 0.3em; }
  .cbody :global(h1) { font-size: 1.16em; }
  .cbody :global(.mention) { color: var(--accent); }
  .cbody :global(:is(ul, ol)) { padding-left: 1.3em; }
  .cacts { display: flex; gap: 14px; margin-top: 1px; }
  .cacts button { all: unset; cursor: pointer; font-size: 12px; color: color-mix(in oklch, var(--ink-3) 85%, transparent); }
  .cacts button:hover, .cacts button:focus-visible, .thread:global(.pd-cur) .cacts button { color: var(--ink-2); }
  .cacts button:hover { color: var(--accent); }
  .muted { color: var(--ink-3); font-size: var(--text-xs); margin: 0; }
  .pc-raw { font: 11px/1.55 var(--font-mono); color: var(--ink-2); background: var(--surface-2); border-radius: 8px; padding: 10px; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
  .composer-row { padding-top: 8px; }
  .composer-row .avatar { top: 10px; left: calc(var(--rail) - 11px); }
  .composer { border: 1px solid var(--hairline); border-radius: 10px; background: var(--surface-0); padding: 7px 10px; }
  .composer:focus-within { border-color: color-mix(in oklch, var(--accent) 55%, var(--hairline)); }
  .composer textarea { all: unset; box-sizing: border-box; display: block; width: 100%; min-height: 22px; field-sizing: content; max-height: 40vh; resize: none; color: var(--ink-1); font: 13px/1.5 var(--font-ui); white-space: pre-wrap; }
  .composer.tall textarea { min-height: 40vh; max-height: 60vh; }
  .crow { display: flex; align-items: center; gap: 10px; margin-top: 6px; }
  .who { font-size: 11.5px; color: var(--ink-3); margin-right: auto; }
  .ic { all: unset; cursor: pointer; color: var(--ink-3); display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 5px; }
  .ic:hover, .ic:focus-visible { color: var(--ink-1); background: var(--surface-2); }
  .send { all: unset; cursor: pointer; color: var(--accent); font-size: 12.5px; font-weight: 600; padding: 2px 4px; }
  .send:disabled { opacity: 0.5; cursor: default; }
  .replying { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: var(--accent); margin-bottom: 4px; }
  .replying button { all: unset; cursor: pointer; color: var(--ink-3); font-size: 14px; padding: 0 4px; }
  :global([data-motion='reduce']) .cm.fresh { animation: none; }
</style>
