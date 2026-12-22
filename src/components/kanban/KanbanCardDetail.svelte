<script lang="ts">
  // A note-Kanban card's detail: an issue without a note of its own
  // (SPEC-QUADRO-VIVO §11, LUMI-272, docs/briefs/issue-model.md §3.5). It is
  // the same panel document as a note issue (PanelDoc: compact header,
  // properties, the body rendered and interactive, then the supporting
  // notes and the actions), so both shapes look and key the same. In the
  // floating panel it is embedded; on the board's own Enter it is a sheet of
  // the panel's width. It never writes text itself: every change is ONE
  // card op (card.edit, card.setMeta, card.toggle, card.archive,
  // card.delete) the board plans against the current text and applies in
  // one transaction (origin lumi:op), so each change is one undo step.
  // Lazy chunk: loaded the first time a card opens.
  import { tick, type Component, type Snippet } from 'svelte';
  import type { CardView, MetaArgs } from '../../lib/kanban/card-view.ts';
  import { addSubtask, withTitle, withRest, dueLabel, dueTone, recurLabel } from '../../lib/kanban/card-view.ts';
  import { renderBlocks, renderTaskStatuses, createDocRenderCache, type TaskPlace } from '../../lib/markdown.ts';
  import { statusSetOf, type TaskStatus } from '@lumi/lfm/status';
  import { applyChanges, taskStatusChanges, type StatusChange } from '../../lib/task-status-edit.ts';
  import { textTaskCounts, entryCaret, hideTitleH1, spotOffset } from '../../lib/panel-body.ts';
  import { clickSpot } from '../../lib/panel-click.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import tnav from '../../lib/i18n/catalog/navapp.ts';
  import { panel as sidePanel } from '../../lib/panel.svelte.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import type { NoteSummary } from '../../lib/types.ts';
  import NoteIcon from '../NoteIcon.svelte';
  import MarkdownView from '../MarkdownView.svelte';
  import { noteProps } from '../../lib/props/placement.svelte.ts';
  import PanelDoc, { type PanelRow, type PanelRowKind } from '../panel/PanelDoc.svelte';
  import PanelHead from '../panel/PanelHead.svelte';
  import tk from '../../lib/i18n/catalog/kanban.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';
  import te from '../../lib/i18n/catalog/editorShell.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    view: CardView;
    /** KanbanCard.text (dedented, tokens included). */
    text: string;
    checked: boolean;
    /** The board shows card checkboxes (`show-checkboxes`); otherwise
     *  the done state lives only in the header's Concluir/Reabrir. */
    showCheck?: boolean;
    lane: string;
    editable: boolean;
    today: string;
    /** Field to focus when the panel opens. */
    focus?: 'title' | 'due' | null;
    /** In the floating side panel (SPEC-NAVEGACAO §4): not a sheet over the board. */
    embedded?: boolean;
    onedit: (text: string) => void;
    onmeta: (m: MetaArgs) => void;
    ontoggle: () => void;
    onarchive: () => void;
    ondelete: () => void;
    onpromote?: () => void;
    onclose: () => void;
    onlink?: (href: string, e: MouseEvent) => void;
    /** The board's book's status registry (undefined: the open book's). */
    statuses?: readonly TaskStatus[] | null;
    /** The side panel's flip / fullscreen / close buttons. */
    controls?: Snippet;
    /** Supporting notes (issue-model §3.5): the board's book, its path, and
     *  the link the board would write to a note id (links contract §2). */
    vaultID?: string | null;
    boardPath?: string;
    bookNotes?: readonly NoteSummary[] | null;
    linkFor?: (id: string) => string | null;
  }
  let { view, text, checked, showCheck = false, lane, editable, today, focus = 'title', embedded = false, onedit, onmeta, ontoggle, onarchive, ondelete, onpromote, onclose, onlink, statuses = undefined, controls: ctlSnippet, vaultID = null, boardPath = '', bookNotes = null, linkFor }: Props = $props();

  const set = $derived(statuses != null ? statusSetOf(statuses) : renderTaskStatuses());

  // ---- title -------------------------------------------------------------
  let titleEl = $state<HTMLTextAreaElement | null>(null);
  let titleDraft = $state('');
  let titleFocused = false;
  $effect(() => {
    const t = view.title;
    if (!titleFocused) titleDraft = t;
  });
  function commitTitle(): void {
    const t = titleDraft.replace(/\s*\n\s*/g, ' ').trim();
    if (!t) {
      titleDraft = view.title;
      return;
    }
    if (t !== view.title) onedit(withTitle(view, t));
  }
  function onTitleKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      commitTitle();
      titleEl?.blur();
      doc?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      titleDraft = view.title;
      titleEl?.blur();
      doc?.focus();
    }
  }
  function fit(el: HTMLTextAreaElement): void {
    const f = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    f();
    el.addEventListener('input', f);
  }

  // ---- focus on open -------------------------------------------------------
  let dueEl = $state<HTMLInputElement | null>(null);
  let doc = $state<{ focus(): void; focusBody(): void; toggleProps(): void } | null>(null);
  let root = $state<HTMLElement | null>(null);
  $effect(() => {
    void tick().then(() => {
      if (focus === 'due' && editable) {
        propsOpen();
        void tick().then(() => {
          dueEl?.focus();
          try {
            dueEl?.showPicker?.();
          } catch {
            /* not allowed without a gesture */
          }
        });
      } else if (focus === null) {
        // Previewing (the side panel follows the cursor): the keyboard stays where it is.
        if (embedded) return;
        root?.focus();
      } else root?.focus();
    });
  });
  /** Open the properties grid (focus on a field). */
  function propsOpen(): void {
    noteProps.setOpen('card', true);
  }

  // ---- metadata (the properties: a lazy chunk, loaded with the panel) -----------
  const meta = $derived(view.meta);
  let Props = $state<Component<any> | null>(null);
  void import('./CardProps.svelte').then((m) => (Props = m.default as Component<any>));

  // ---- body: one rendered, interactive text (description + tasks) -------------
  const cache = createDocRenderCache();
  // A first H1 that repeats the card's title is not rendered (same lines).
  const shown = $derived(hideTitleH1(view.rest, view.title));
  const blocks = $derived(renderBlocks(shown, { cache, taskStatuses: statuses ?? undefined }));
  function dblEdit(e: MouseEvent): void {
    if ((e.target as HTMLElement).closest('a, input, button, .md-task')) return;
    const spot = clickSpot(e, view.rest, e.currentTarget as HTMLElement);
    window.getSelection()?.removeAllRanges();
    editDesc(spot ? spotOffset(view.rest, spot) : null);
  }
  const counts = $derived(textTaskCounts(view.rest, (s) => set.of(s).type, today));
  /** A task in the card's text: one card.edit (one undo step). */
  function changeTask(at: TaskPlace, change: StatusChange = { cycle: true }): void {
    if (!editable) return;
    const r = taskStatusChanges(view.rest, at, change, set);
    if (!r) return void toasts.push(te.headless.taskGone, 'warn');
    if (!r.changes.length) return;
    onedit(withRest(text, applyChanges(view.rest, r.changes)));
  }
  function cancelTask(at: TaskPlace): void {
    const list = set.list;
    const symbol = set.of(at.symbol).type === 'CANCELLED' ? (list.find((x) => x.type === 'TODO')?.symbol ?? ' ') : (list.find((x) => x.type === 'CANCELLED')?.symbol ?? '-');
    changeTask(at, { symbol });
  }
  let subDraft = $state('');
  function addSub(): void {
    if (!subDraft.trim()) return;
    onedit(withRest(text, addSubtask(view.rest, subDraft)));
    subDraft = '';
  }
  let descEditing = $state(false);
  let descDraft = $state('');
  let descEl = $state<HTMLTextAreaElement | null>(null);
  /** The description's editor (SPEC-QUADRO-VIVO §11 "Reading first"): the
   *  body reads until `e` / `Enter` / `i` / `a` on its row, the pencil or a
   *  double click; the caret lands after the first paragraph's last
   *  character (the text area is modeless), or at the clicked spot. */
  /** The caret at the last leave, per card (by title), while the panel lives. */
  const keptCaret = new Map<string, number>();
  function editDesc(at: number | null = null): void {
    if (!editable) return void toasts.push(tnav.body.readOnly, 'warn');
    descDraft = view.rest;
    descEditing = true;
    const pos = Math.min(descDraft.length, at ?? keptCaret.get(view.title) ?? (descDraft.trim() ? entryCaret(descDraft, view.title) + 1 : 0));
    void tick().then(() => {
      descEl?.focus();
      descEl?.setSelectionRange(pos, pos);
    });
  }
  /** Leaving commits the one `card.edit`; the keyboard returns to the body row. */
  function commitDesc(): void {
    if (!descEditing) return;
    if (descEl) keptCaret.set(view.title, descEl.selectionStart);
    descEditing = false;
    if (descDraft.replace(/\s+$/, '') !== view.rest.replace(/\s+$/, '')) onedit(withRest(text, descDraft));
    doc?.focusBody();
  }
  function onDescKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      commitDesc();
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      commitDesc();
    }
  }

  // ---- supporting notes (issue-model §3.5): a shared lazy chunk -------------------
  let Support = $state<Component<any> | null>(null);
  void import('../panel/SupportNotes.svelte').then((m) => (Support = m.default as Component<any>));
  function appendLink(link: string): void {
    const r = view.rest.replace(/\s+$/, '');
    onedit(withRest(text, r ? `${r}\n${link}` : link));
  }
  // ---- actions ------------------------------------------------------------------
  let confirming = $state(false);
  let promoting = $state(false);

  // ---- keys (the panel's one row list, E18) ------------------------------------
  function command(cmd: string, r: PanelRow | null, _args?: Record<string, unknown>): boolean {
    const kind = r?.kind ?? 'field';
    switch (cmd) {
      case 'task.cycle':
        if (!r?.task) return false;
        changeTask(r.task, { cycle: true });
        return true;
      case 'task.cancel':
        if (!r?.task) return false;
        cancelTask(r.task);
        return true;
      case 'project.item.toggle':
        if (kind !== 'field' && r) return true;
        if (editable) ontoggle();
        return true;
      case 'project.item.edit':
        if (kind === 'body' || kind === 'task' || !r) return editDesc(), true;
        if (kind === 'field' && r.id === 'title') return titleEl?.focus(), true;
        return false;
    }
    return false;
  }
  function unhandled(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'i') {
      e.preventDefault();
      editDesc();
    } else if (e.key === 'p' && editable && onpromote) {
      // `p` asks to promote from any row; `y` / Enter on "Promover" runs it.
      e.preventDefault();
      promoting = true;
    } else if (e.key === 'y' && promoting) {
      e.preventDefault();
      promoting = false;
      onpromote?.();
    } else if (e.key === 'Escape' || (e.key === 'q' && !embedded)) {
      e.preventDefault();
      if (promoting) promoting = false;
      else if (confirming) confirming = false;
      else onclose();
    }
  }
  /** The board's keys never see what happens here (the sheet sits on it). */
  function shield(e: KeyboardEvent): void {
    e.stopPropagation();
  }
  function legend(kind: PanelRowKind): { mode: string; items: { keys: string; label: string }[] } {
    const k = tq.keys;
    const rowKeys =
      kind === 'task' ? [{ keys: 'x', label: k.status }, { keys: 'X', label: k.cancel }]
      : kind === 'note' || kind === 'action' ? [{ keys: '⏎', label: k.open }]
      : [{ keys: 'e', label: k.edit }, { keys: 'x', label: k.done }];
    return { mode: k.panelMode, items: [{ keys: 'j k', label: k.row }, ...rowKeys, { keys: 'i', label: k.text }, ...(onpromote && editable ? [{ keys: promoting ? 'y' : 'p', label: tk.detail.promoteConfirm.toLowerCase() }] : []), { keys: 'Esc', label: k.close }] };
  }
  const fmtDate = (d: string) => dueLabel(today, d);
  const panelW = $derived(sidePanel.width);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="kbd" class:moving={motionAllowed() && !embedded} class:embedded style={!embedded && panelW ? `width: min(${panelW}px, 100%)` : undefined} onkeydown={shield} data-testid="kanban-card-sheet">
  <PanelDoc bind:this={doc} bind:root propsContext="card" escClosesProps={false} testid="kanban-card-detail" role="dialog" label={tk.detail.label} {today} {legend} oncommand={command} onunhandled={unhandled} bodyRow>
    {#snippet head()}
      <PanelHead kicker={tq.panel.kickerCard} done={counts.done} doing={counts.doing} todo={counts.todo} late={counts.late}>
        {#snippet icon()}
          {#if showCheck}<button class="kbd-check" class:on={checked} type="button" role="checkbox" aria-checked={checked} aria-label={checked ? tk.card.reopen : tk.card.complete} disabled={!editable} onclick={ontoggle}><svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          {:else}<NoteIcon kind="task" size={15} tone="ink" dash />{/if}
        {/snippet}
        {#snippet titleEditor()}
          <textarea
            class="kbd-title"
            data-no-draft
            class:done={checked}
            rows="1"
            bind:this={titleEl}
            bind:value={titleDraft}
            use:fit
            readonly={!editable}
            onfocus={() => (titleFocused = true)}
            onblur={() => {
              titleFocused = false;
              commitTitle();
            }}
            onkeydown={onTitleKey}
            aria-label={tk.detail.title}
            data-testid="kanban-detail-title"
          ></textarea>
        {/snippet}
        {#snippet chips()}
          <span class="kbd-lane" title={tk.detail.label}>{lane || tk.lane.untitled}</span>
          {#if meta.due}<span class="kbd-chip tone-{dueTone(today, meta.due, checked)}" data-testid="kanban-detail-due-chip">{fmtDate(meta.due)}{#if meta.time} {meta.time}{/if}</span>{/if}
          {#if view.dates.recurrence}<span class="kbd-chip">{recurLabel(view.dates.recurrence)}</span>{/if}
        {/snippet}
        {#snippet controls()}
          <button class="ui-btn ghost sm kbd-done" class:on={checked} type="button" aria-pressed={checked} disabled={!editable} onclick={ontoggle} title={checked ? tk.detail.reopenTitle : tk.detail.completeTitle} data-testid="kanban-detail-done">{checked ? tk.detail.reopen : tk.detail.complete}</button>
          {#if editable}<button type="button" class="ui-btn ghost sm icon" onclick={() => editDesc()} aria-label={tk.detail.edit} title={tq.panel.editTitle}><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 13l.6-2.6L10.8 3.2a1.4 1.4 0 0 1 2 2L5.6 12.4z M9.8 4.2l2 2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" /></svg></button>{/if}
          {#if ctlSnippet}{@render ctlSnippet()}{:else if !embedded}<button class="ui-btn ghost sm icon" type="button" onclick={onclose} aria-label={tk.detail.close} title={tk.detail.closeTitle}><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>{/if}
        {/snippet}
      </PanelHead>
    {/snippet}

    {#snippet props(all: boolean, _rail: boolean)}
      {#if Props}<Props {view} {editable} {today} {onmeta} {fmtDate} {all} bind:dueEl onback={() => doc?.focus()} onmore={() => doc?.toggleProps()} />{/if}
    {/snippet}

    {#snippet main()}
      {#if descEditing}
        <textarea class="kbd-desc" data-no-draft bind:this={descEl} bind:value={descDraft} use:fit onblur={commitDesc} onkeydown={onDescKey} aria-label={tk.detail.descriptionLabel} placeholder={tk.detail.descriptionPlaceholder}></textarea>
        <p class="kbd-muted">{tk.detail.editHint}</p>
      {:else if view.rest.trim()}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="kbd-body lumi-prose compact" ondblclick={dblEdit} data-testid="kanban-detail-body" data-reading="true">
          <MarkdownView {blocks} source={shown} rise={false} statusSet={set} {onlink} ontoggletask={editable ? changeTask : undefined} />
        </div>
      {:else}
        <p class="kbd-muted">{editable ? tk.detail.noDescriptionEditable : tk.detail.noDescription}</p>
      {/if}
      {#if !descEditing}
        <button class="kbd-act edit" type="button" data-prow="action" data-prow-id="edit-desc" disabled={!editable} onclick={() => editDesc()} data-testid="kanban-edit-desc">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 3H4a1 1 0 00-1 1v8a1 1 0 001 1h8a1 1 0 001-1V8M7 9l.4-2L12 2.5l1.5 1.5L9 8.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
          {tk.detail.editDesc}
        </button>
      {/if}
      {#if editable && !descEditing}
        <input class="kbd-add-sub" data-prow="field" data-prow-id="addsub" bind:value={subDraft} onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); addSub(); } else if (e.key === 'Escape') { e.preventDefault(); (e.currentTarget as HTMLElement).blur(); doc?.focus(); } }} placeholder={tk.detail.addSubtask} aria-label={tk.detail.addSubtask} />
      {/if}
    {/snippet}

    {#snippet after()}
      {#if Support}<Support {text} {editable} {vaultID} {boardPath} {bookNotes} {linkFor} {onlink} onappend={appendLink} onback={() => doc?.focus()} />{/if}
    {/snippet}

    {#snippet tail()}
      {#if promoting && onpromote && editable}
        <section class="kbd-promote" role="group" aria-label={tk.detail.promote} data-testid="kanban-promote-preview">
          <h4>{tk.detail.promote}</h4>
          <p>{fmt(tk.detail.promotePreview, { title: view.title })}</p>
          <div class="kbd-pv lumi-prose compact"><strong>{view.title}</strong>{#if view.rest.trim()}<pre>{view.rest.split('\n').slice(0, 6).join('\n')}{view.rest.split('\n').length > 6 ? '\n…' : ''}</pre>{/if}</div>
          <div class="kbd-row">
            <button class="ui-btn sm primary" type="button" data-prow="action" data-prow-id="promote-yes" onclick={() => { promoting = false; onpromote?.(); }} data-testid="kanban-promote-yes">{tk.detail.promoteConfirm}</button>
            <button class="ui-btn ghost sm" type="button" data-prow="action" data-prow-id="promote-cancel" onclick={() => (promoting = false)}>{tk.detail.cancel}</button>
          </div>
        </section>
      {/if}
      <section class="kbd-actions" aria-label={tk.detail.actionsHead}>
        <h4>{tk.detail.actionsHead}</h4>
        {#if confirming}
          <div class="kbd-row">
            <span class="kbd-confirm" role="alertdialog" aria-label={tk.detail.deleteConfirmLabel}>{tk.detail.deleteConfirm}</span>
            <button class="ui-btn sm danger" type="button" data-prow="action" data-prow-id="del-yes" onclick={ondelete} data-testid="kanban-detail-delete-yes">{tk.detail.delete}</button>
            <button class="ui-btn ghost sm" type="button" data-prow="action" data-prow-id="del-cancel" onclick={() => (confirming = false)}>{tk.detail.cancel}</button>
          </div>
        {:else}
          {#if onpromote}
            <button class="kbd-act prom" type="button" data-prow="action" data-prow-id="promote" disabled={!editable} onclick={() => (promoting = true)} data-testid="kanban-promote">
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9.5 2H4.5A1.5 1.5 0 003 3.5v9A1.5 1.5 0 004.5 14h7a1.5 1.5 0 001.5-1.5V5.5L9.5 2zM9.5 2v3.5H13M8 12V8M6 10l2-2 2 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              {tk.detail.promoteMore}
            </button>
          {/if}
          <div class="kbd-row">
            <button class="kbd-act" type="button" data-prow="action" data-prow-id="archive" disabled={!editable} onclick={onarchive}>
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2.5 3.5h11v3h-11zM3.5 6.5v6a1 1 0 001 1h7a1 1 0 001-1v-6M6.5 9h3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              {tk.detail.archive}
            </button>
            <button class="kbd-act del" type="button" data-prow="action" data-prow-id="delete" disabled={!editable} onclick={() => (confirming = true)}>
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.6a1 1 0 001 .9h3.8a1 1 0 001-.9l.6-8.6M7 7v4.5M9 7v4.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
              {tk.detail.delete}
            </button>
          </div>
        {/if}
      </section>
    {/snippet}
  </PanelDoc>
</div>

<style>

  .kbd {
    position: absolute;
    /* Below the board's bar: the mode switch stays reachable. */
    top: 37px;
    right: 0;
    bottom: 0;
    /* The floating panel's width (SPEC-NAVEGACAO §4.2), LUMI-272. */
    width: min(clamp(360px, 38vw, 560px), 100%);
    z-index: 30;
    box-sizing: border-box;
    background: var(--surface-1, var(--color-background));
    border-left: 1px solid var(--hairline);
    box-shadow: var(--shadow-pop);
    color: var(--color-text);
  }
  .kbd.embedded { position: relative; top: auto; width: auto; height: 100%; border-left: 0; box-shadow: none; background: transparent; }
  .kbd.moving { animation: kbd-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  @keyframes kbd-in { from { transform: translateX(24px); opacity: 0; } }
  .kbd-done.on { color: var(--color-primary); }
  .kbd-lane { font-size: 12px; color: var(--ink-2); white-space: nowrap; }
  .kbd-chip { font: 11px var(--font-mono); color: var(--ink-2); white-space: nowrap; }
  .kbd-chip.tone-overdue { color: var(--color-warning); }
  .kbd-chip.tone-soon { color: var(--color-accent, var(--accent)); }
  .kbd-chip.tone-done { color: var(--ink-3); }
  .kbd-title {
    flex: 1;
    min-width: 0;
    resize: none;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--md-heading, var(--color-text));
    font: inherit;
    font-size: 1.02rem;
    font-weight: 640;
    line-height: 1.3;
    padding: 0 6px;
    margin: -1px 0 0 -6px;
    overflow: hidden;
  }
  .kbd-title:hover { border-color: var(--hairline); }
  .kbd-title:focus { outline: none; border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--ring); }
  .kbd-title.done { color: var(--ink-3); text-decoration: line-through; }
  .kbd-check {
    flex: none;
    width: 16px;
    height: 16px;
    padding: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 1.5px solid var(--hairline-strong);
    background: transparent;
    color: transparent;
    cursor: pointer;
  }
  .kbd-check:hover:not(:disabled) { border-color: var(--color-success, var(--color-primary)); color: var(--ink-3); }
  .kbd-check.on { background: var(--color-success, var(--color-primary)); border-color: transparent; color: var(--color-background); }
  .kbd-body { max-width: none; font-size: var(--text-sm); }
  .kbd-add-sub { width: 100%; box-sizing: border-box; margin-top: 6px; height: 26px; padding: 0 8px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: var(--color-background); color: var(--color-text); font: inherit; font-size: var(--text-sm); }
  .kbd-add-sub:focus { outline: none; border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--ring); }
  .kbd-desc {
    width: 100%;
    min-height: 96px;
    box-sizing: border-box;
    resize: vertical;
    border: 1px solid var(--color-primary);
    border-radius: var(--radius-sm);
    background: var(--color-background);
    color: var(--color-text);
    font: inherit;
    font-family: var(--font-mono);
    font-size: 13px;
    line-height: 1.5;
    padding: 6px 8px;
    outline: none;
  }
  .kbd-promote h4 { margin: 0 0 2px; display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-3); font-weight: 500; }
  .kbd-row { display: flex; gap: 6px; flex-wrap: wrap; }
  .kbd-promote { display: grid; gap: 6px; padding: 10px; border: 1px solid color-mix(in oklch, var(--accent) 40%, var(--hairline)); border-radius: 10px; background: var(--accent-wash); }
  .kbd-promote p { margin: 0; font-size: var(--text-xs); color: var(--ink-2); }
  .kbd-pv { padding: 8px 10px; border-radius: 8px; background: var(--surface-0); border: 1px solid var(--hairline); font-size: var(--text-xs); }
  .kbd-pv pre { margin: 4px 0 0; font: 11px/1.45 var(--font-mono); color: var(--ink-2); white-space: pre-wrap; overflow-wrap: anywhere; }
  .kbd-muted { margin: 0; color: var(--ink-3); font-size: var(--text-xs); }
  .kbd-actions { display: grid; gap: 4px; padding-top: 8px; }
  .kbd-actions h4 { margin: 0 0 2px; font-size: 12.5px; color: var(--ink-3); font-weight: 500; }
  .kbd-actions .kbd-row { justify-content: space-between; align-items: center; }
  .kbd-act { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 8px; min-height: 26px; padding: 2px 6px; margin: 0 -6px; border-radius: 6px; cursor: pointer; font-size: var(--text-sm); color: var(--ink-2); }
  .kbd-act:hover:not(:disabled) { background: var(--surface-2); }
  .kbd-act:disabled { color: var(--ink-3); opacity: 0.7; cursor: default; }
  .kbd-act.prom { color: var(--accent); }
  .kbd-act.del { color: var(--color-error); margin: 0 -6px 0 0; }
  .kbd-act.edit { color: var(--ink-3); font-size: var(--text-xs); margin-top: 4px; }
  .kbd-confirm { font-size: var(--text-sm); flex: 1; }
  .danger { background: var(--color-error); color: var(--color-background); border-color: transparent; }
  @media (max-width: 640px) { .kbd { width: 100%; border-left: none; } }
</style>
