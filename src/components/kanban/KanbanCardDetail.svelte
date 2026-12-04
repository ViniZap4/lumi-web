<script lang="ts">
  // Card detail panel (batch 2026-12-02, DESIGN "Kanban"): a side sheet
  // over the board. It never writes text itself: every field change is
  // ONE card op (card.edit, card.setMeta, card.toggle, card.archive,
  // card.delete) the board plans against the current text and applies
  // in one transaction (origin lumi:op), so each change is one undo step.
  // Lazy chunk: loaded the first time a card opens.
  import { tick } from 'svelte';
  import type { CardView, MetaArgs } from '../../lib/kanban/card-view.ts';
  import { subtasks, toggleSubtask, addSubtask, withTitle, withRest, dueLabel, recurLabel } from '../../lib/kanban/card-view.ts';
  import { askNotifyOnFirstReminder } from '../../lib/dates/notify.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import DateIcon from '../DateIcon.svelte';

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
    onedit: (text: string) => void;
    onmeta: (m: MetaArgs) => void;
    ontoggle: () => void;
    onarchive: () => void;
    ondelete: () => void;
    onpromote?: () => void;
    onclose: () => void;
    onlink?: (href: string, e: MouseEvent) => void;
    /** The board's book's status registry (undefined: the open book's). */
    statuses?: readonly import('../../lib/ops/status.ts').TaskStatus[] | null;
  }
  let { view, text, checked, showCheck = false, lane, editable, today, focus = 'title', onedit, onmeta, ontoggle, onarchive, ondelete, onpromote, onclose, onlink, statuses = undefined }: Props = $props();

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
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      commitTitle();
      titleEl?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      titleDraft = view.title;
      onclose();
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
  let panel = $state<HTMLElement | null>(null);
  $effect(() => {
    void tick().then(() => {
      if (focus === 'due' && dueEl && editable) {
        dueEl.focus();
        try {
          dueEl.showPicker?.();
        } catch {
          /* not allowed without a gesture */
        }
      } else if (titleEl && editable) {
        titleEl.focus();
        titleEl.setSelectionRange(titleEl.value.length, titleEl.value.length);
      } else panel?.focus();
    });
  });

  // ---- metadata ----------------------------------------------------------
  const meta = $derived(view.meta);
  function setField(k: 'due' | 'time' | 'est', v: string): void {
    const val = v.trim();
    if (k === 'est') {
      if (val === '') return onmeta({ set: { est: null } });
      const n = Number(val.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) return;
      if (n !== meta.est) onmeta({ set: { est: n } });
      return;
    }
    if ((val || null) !== (meta[k] ?? null)) onmeta({ set: { [k]: val || null } });
  }
  // ---- dates (SPEC-DATES): recurrence and reminder ------------------------------
  const RECUR = ['every day', 'every weekday', 'every week', 'every 2 weeks', 'every month', 'every year'];
  const recurChoices = $derived(view.dates.recurrence && !RECUR.includes(view.dates.recurrence) ? [view.dates.recurrence, ...RECUR] : RECUR);
  function setRecur(v: string): void {
    const val = v || null;
    if (val !== (view.dates.recurrence ?? null)) onmeta({ dates: { recurrence: val } });
  }
  const remindDate = $derived(view.dates.remind?.slice(0, 10) ?? '');
  const remindTime = $derived(view.dates.remind && view.dates.remind.length >= 16 ? view.dates.remind.slice(11) : '');
  function setRemind(date: string, time: string): void {
    const val = date ? (time ? `${date} ${time}` : date) : null;
    if (val === (view.dates.remind ?? null)) return;
    if (val && !view.dates.remind) void askNotifyOnFirstReminder();
    onmeta({ dates: { remind: val } });
  }

  function setPriority(p: string | null): void {
    if (p !== (meta.priority ?? null)) onmeta({ set: { priority: p } });
  }

  const TAG = /^[\p{L}\p{N}_/-]+$/u;
  const USER = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
  let tagDraft = $state('');
  let userDraft = $state('');
  let fieldError = $state<string | null>(null);
  function addList(kind: 'tags' | 'assignees'): void {
    const raw = (kind === 'tags' ? tagDraft : userDraft).trim().replace(/^[#@]/, '');
    if (!raw) return;
    const ok = kind === 'tags' ? TAG.test(raw) && !/^p[1-3]$/.test(raw) : USER.test(raw);
    if (!ok) {
      fieldError = kind === 'tags' ? 'Tag inválida: use letras, números, _ / -' : 'Nome inválido: use letras, números, _ . -';
      return;
    }
    fieldError = null;
    onmeta({ [kind]: { add: [raw] } });
    if (kind === 'tags') tagDraft = '';
    else userDraft = '';
  }
  function listKey(e: KeyboardEvent, kind: 'tags' | 'assignees'): void {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addList(kind);
    } else if (e.key === 'Backspace' && !(kind === 'tags' ? tagDraft : userDraft)) {
      const list = kind === 'tags' ? meta.tags : meta.assignees;
      const last = list?.[list.length - 1];
      if (last) onmeta({ [kind]: { remove: [last] } });
    }
  }

  // ---- body: subtasks + description ------------------------------------------
  const subs = $derived(subtasks(view.rest));
  const subsDone = $derived(subs.filter((s) => s.checked).length);
  let subDraft = $state('');
  function addSub(): void {
    if (!subDraft.trim()) return;
    onedit(withRest(text, addSubtask(view.rest, subDraft)));
    subDraft = '';
  }
  const descMd = $derived(
    view.rest
      .split('\n')
      .filter((_, i) => !subs.some((s) => s.line === i))
      .join('\n')
      .trim(),
  );
  const descHTML = $derived(descMd ? renderMarkdown(descMd, statuses !== undefined ? { taskStatuses: statuses } : {}) : '');
  let descEditing = $state(false);
  let descDraft = $state('');
  function editDesc(): void {
    if (!editable) return;
    descDraft = view.rest;
    descEditing = true;
  }
  function commitDesc(): void {
    descEditing = false;
    if (descDraft.replace(/\s+$/, '') !== view.rest.replace(/\s+$/, '')) onedit(withRest(text, descDraft));
  }
  function onDescKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      descEditing = false;
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      commitDesc();
    }
  }
  function onBodyClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || !onlink) return;
    e.preventDefault();
    const wl = a.getAttribute('data-wiki-link');
    onlink(wl != null ? `[[${wl}]]` : (a.getAttribute('href') ?? ''), e);
  }

  let confirming = $state(false);
  function onPanelKey(e: KeyboardEvent): void {
    // The board's keys never see what happens in the panel.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (confirming) confirming = false;
      else onclose();
    }
  }
  const fmtDate = (d: string) => dueLabel(today, d);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="kbd"
  class:moving={motionAllowed()}
  bind:this={panel}
  role="dialog"
  aria-label="Detalhes do cartão"
  tabindex="-1"
  data-testid="kanban-card-detail"
  onkeydown={onPanelKey}
>
  <header class="kbd-head">
    <span class="kbd-lane">{lane || 'Sem título'}</span>
    <span class="kbd-head-actions">
      <button class="ui-btn ghost sm kbd-done" class:on={checked} type="button" aria-pressed={checked} disabled={!editable} onclick={ontoggle} title={checked ? 'Reabrir o cartão' : 'Concluir o cartão'} data-testid="kanban-detail-done">{checked ? 'Reabrir' : 'Concluir'}</button>
      <button class="ui-btn ghost sm icon" type="button" onclick={onclose} aria-label="Fechar" title="Fechar (Esc)">✕</button>
    </span>
  </header>

  <div class="kbd-title-row">
    {#if showCheck}<button
      class="kbd-check"
      class:on={checked}
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={checked ? 'Reabrir cartão' : 'Concluir cartão'}
      disabled={!editable}
      onclick={ontoggle}
    ><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>{/if}
    <textarea
      class="kbd-title"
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
      aria-label="Título do cartão"
      data-testid="kanban-detail-title"
    ></textarea>
  </div>

  <div class="kbd-fields">
    <label class="kbd-f">
      <span class="kbd-lab"><DateIcon kind="calendar" />Prazo</span>
      <span class="kbd-inline">
        <input type="date" bind:this={dueEl} value={meta.due ?? ''} disabled={!editable} onchange={(e) => setField('due', e.currentTarget.value)} aria-label="Prazo" data-testid="kanban-detail-due" />
        <input type="time" value={meta.time ?? ''} disabled={!editable} onchange={(e) => setField('time', e.currentTarget.value)} aria-label="Hora" />
      </span>
    </label>
    <label class="kbd-f">
      <span class="kbd-lab"><DateIcon kind="repeat" />Repetir</span>
      <span class="kbd-inline">
        <select value={view.dates.recurrence ?? ''} disabled={!editable} onchange={(e) => setRecur(e.currentTarget.value)} aria-label="Repetir" data-testid="kanban-detail-recur">
          <option value="">Não repete</option>
          {#each recurChoices as r (r)}<option value={r}>{recurLabel(r)}</option>{/each}
        </select>
        {#if view.dates.recurrence && !meta.due}<small>precisa de um prazo</small>{/if}
      </span>
    </label>
    <div class="kbd-f">
      <span class="kbd-lab"><DateIcon kind="bell" />Lembrete</span>
      <span class="kbd-inline">
        <input type="date" value={remindDate} disabled={!editable} onchange={(e) => setRemind(e.currentTarget.value, remindTime || (meta.time ?? ''))} aria-label="Data do lembrete" data-testid="kanban-detail-remind" />
        <input type="time" value={remindTime} disabled={!editable || !remindDate} onchange={(e) => setRemind(remindDate, e.currentTarget.value)} aria-label="Hora do lembrete" />
        {#if view.dates.remind && editable}<button type="button" class="ui-btn ghost sm icon" onclick={() => setRemind('', '')} aria-label="Remover lembrete" title="Remover lembrete">×</button>{/if}
      </span>
    </div>
    <div class="kbd-f">
      <span>Prioridade</span>
      <div class="ui-seg kbd-prio" role="group" aria-label="Prioridade">
        <button type="button" class:active={!meta.priority} aria-pressed={!meta.priority} disabled={!editable} onclick={() => setPriority(null)}>—</button>
        {#each ['p1', 'p2', 'p3'] as p (p)}
          <button type="button" class="prio-{p}" class:active={meta.priority === p} aria-pressed={meta.priority === p} disabled={!editable} onclick={() => setPriority(p)}><span class="flag" aria-hidden="true"></span>{p.toUpperCase()}</button>
        {/each}
      </div>
    </div>
    <div class="kbd-f">
      <span>Tags</span>
      <div class="kbd-tokens">
        {#each meta.tags ?? [] as t (t)}
          <span class="kbd-pill">#{t}{#if editable}<button type="button" aria-label="Remover tag {t}" onclick={() => onmeta({ tags: { remove: [t] } })}>×</button>{/if}</span>
        {/each}
        {#if editable}<input bind:value={tagDraft} onkeydown={(e) => listKey(e, 'tags')} onblur={() => addList('tags')} placeholder="Adicionar tag" aria-label="Adicionar tag" />{/if}
      </div>
    </div>
    <div class="kbd-f">
      <span>Responsáveis</span>
      <div class="kbd-tokens">
        {#each meta.assignees ?? [] as u (u)}
          <span class="kbd-pill user">@{u}{#if editable}<button type="button" aria-label="Remover {u}" onclick={() => onmeta({ assignees: { remove: [u] } })}>×</button>{/if}</span>
        {/each}
        {#if editable}<input bind:value={userDraft} onkeydown={(e) => listKey(e, 'assignees')} onblur={() => addList('assignees')} placeholder="@usuário" aria-label="Adicionar responsável" />{/if}
      </div>
    </div>
    <label class="kbd-f">
      <span>Estimativa</span>
      <span class="kbd-inline">
        <input class="kbd-est" type="number" min="0" step="0.5" value={meta.est ?? ''} disabled={!editable} onchange={(e) => setField('est', e.currentTarget.value)} aria-label="Estimativa em pontos" />
        <small>pontos</small>
      </span>
    </label>
    {#if fieldError}<p class="kbd-error" role="alert">{fieldError}</p>{/if}
  </div>

  <section class="kbd-sec">
    <h4>Subtarefas {#if subs.length}<small>{subsDone}/{subs.length}</small>{/if}</h4>
    {#if subs.length}
      <ul class="kbd-subs">
        {#each subs as s (s.line)}
          <li>
            <label>
              <input type="checkbox" checked={s.checked} disabled={!editable} onchange={() => onedit(withRest(text, toggleSubtask(view.rest, s.line)))} />
              <span class:done={s.checked}>{s.text}</span>
            </label>
          </li>
        {/each}
      </ul>
    {/if}
    {#if editable}
      <input class="kbd-add-sub" bind:value={subDraft} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSub(); } }} placeholder="Adicionar subtarefa" aria-label="Adicionar subtarefa" />
    {/if}
  </section>

  <section class="kbd-sec">
    <h4>Descrição {#if editable && !descEditing}<button class="ui-btn ghost sm" type="button" onclick={editDesc}>Editar</button>{/if}</h4>
    {#if descEditing}
      <!-- svelte-ignore a11y_autofocus -->
      <textarea class="kbd-desc" bind:value={descDraft} use:fit onblur={commitDesc} onkeydown={onDescKey} autofocus aria-label="Descrição (markdown)" placeholder="Markdown: listas, links, - [ ] subtarefas…"></textarea>
    {:else if descHTML}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="kbd-desc-view lumi-prose compact md-body" onclick={onBodyClick} ondblclick={editDesc}>{@html descHTML}</div>
    {:else}
      <p class="kbd-muted">{editable ? 'Sem descrição. Clique em Editar para escrever.' : 'Sem descrição.'}</p>
    {/if}
  </section>

  {#if meta.created || meta.done}
    <p class="kbd-stamps">
      {#if meta.created}Criado {fmtDate(meta.created)}{/if}{#if meta.created && meta.done} · {/if}{#if meta.done}Concluído {fmtDate(meta.done)}{/if}
    </p>
  {/if}

  {#if editable}
    <footer class="kbd-actions">
      {#if confirming}
        <span class="kbd-confirm" role="alertdialog" aria-label="Excluir cartão?">Excluir este cartão?</span>
        <button class="ui-btn sm danger" type="button" onclick={ondelete} data-testid="kanban-detail-delete-yes">Excluir</button>
        <button class="ui-btn ghost sm" type="button" onclick={() => (confirming = false)}>Cancelar</button>
      {:else}
        <button class="ui-btn ghost sm" type="button" onclick={onarchive}>Arquivar</button>
        {#if onpromote}<button class="ui-btn ghost sm" type="button" onclick={onpromote}>Promover a nota</button>{/if}
        <span class="kbd-spacer"></span>
        <button class="ui-btn ghost sm kbd-del" type="button" onclick={() => (confirming = true)}>Excluir</button>
      {/if}
    </footer>
  {/if}
</div>

<style>
  .kbd {
    position: absolute;
    /* Below the board's bar: the mode switch stays reachable. */
    top: 37px;
    right: 0;
    bottom: 0;
    width: min(400px, 100%);
    z-index: 30;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 12px 16px 16px;
    box-sizing: border-box;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--surface-1, var(--color-background));
    border-left: 1px solid var(--hairline);
    box-shadow: var(--shadow-pop);
    outline: none;
    color: var(--color-text);
  }
  .kbd.moving { animation: kbd-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  @keyframes kbd-in { from { transform: translateX(24px); opacity: 0; } }
  .kbd-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .kbd-head-actions { display: inline-flex; align-items: center; gap: 4px; }
  .kbd-done.on { color: var(--color-primary); }
  .kbd-lane { font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: 0.06em; }
  .kbd-title-row { display: flex; align-items: flex-start; gap: 10px; }
  .kbd-title {
    flex: 1;
    min-width: 0;
    resize: none;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-lg, 1.125rem);
    font-weight: 600;
    line-height: 1.35;
    padding: 2px 6px;
    margin-left: -6px;
    overflow: hidden;
  }
  .kbd-title:hover { border-color: var(--hairline); }
  .kbd-title:focus { outline: none; border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--ring); }
  .kbd-title.done { color: var(--ink-3); text-decoration: line-through; }
  .kbd-check {
    flex: none;
    width: 18px;
    height: 18px;
    margin-top: 6px;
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
  .kbd-fields { display: grid; gap: 10px; }
  .kbd-f { display: grid; grid-template-columns: 96px 1fr; align-items: center; gap: 10px; font-size: var(--text-sm); }
  .kbd-f > span:first-child { color: var(--ink-3); font-size: var(--text-xs); }
  .kbd-lab { display: inline-flex; align-items: center; gap: 5px; }
  .kbd-inline { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .kbd-inline small { color: var(--ink-3); }
  .kbd input:not([type='checkbox']), .kbd select {
    height: 28px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-background);
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-sm);
    color-scheme: inherit;
    min-width: 0;
  }
  .kbd input:focus, .kbd select:focus { outline: none; border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--ring); }
  .kbd-est { width: 80px; }
  .kbd-prio button { display: inline-flex; align-items: center; gap: 4px; }
  .flag { width: 7px; height: 9px; clip-path: polygon(0 0, 100% 25%, 0 55%); background: currentColor; }
  .prio-p1 .flag { color: var(--color-error); }
  .prio-p2 .flag { color: var(--color-warning); }
  .prio-p3 .flag { color: var(--color-info); }
  .kbd-tokens { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .kbd-tokens input { flex: 1; min-width: 100px; }
  .kbd-pill { display: inline-flex; align-items: center; gap: 2px; padding: 1px 4px 1px 8px; border-radius: 999px; font-size: var(--text-xs); background: var(--tint-hover); }
  .kbd-pill button { border: none; background: none; color: var(--ink-3); cursor: pointer; padding: 0 4px; font-size: 13px; line-height: 1; }
  .kbd-pill button:hover { color: var(--color-error); }
  .kbd-error { margin: 0; color: var(--color-error); font-size: var(--text-xs); }
  .kbd-sec { display: grid; gap: 6px; }
  .kbd-sec h4 { margin: 0; display: flex; align-items: center; gap: 8px; font-size: var(--text-xs); color: var(--ink-3); font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
  .kbd-sec h4 small { font-weight: 500; text-transform: none; font-variant-numeric: tabular-nums; }
  .kbd-subs { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  .kbd-subs label { display: flex; gap: 8px; align-items: center; font-size: var(--text-sm); cursor: pointer; }
  .kbd-subs .done { color: var(--ink-3); text-decoration: line-through; }
  .kbd-add-sub { width: 100%; box-sizing: border-box; }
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
  .kbd-desc-view { max-width: none; font-size: var(--text-sm); }
  .kbd-muted, .kbd-stamps { margin: 0; color: var(--ink-3); font-size: var(--text-xs); }
  .kbd-actions { margin-top: auto; display: flex; align-items: center; gap: 6px; padding-top: 10px; border-top: 1px solid var(--hairline); flex-wrap: wrap; }
  .kbd-spacer { flex: 1; }
  .kbd-del { color: var(--color-error); }
  .kbd-confirm { font-size: var(--text-sm); flex: 1; }
  .danger { background: var(--color-error); color: var(--color-background); border-color: transparent; }
  @media (max-width: 640px) { .kbd { width: 100%; border-left: none; } }
</style>
