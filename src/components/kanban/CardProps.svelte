<script lang="ts">
  // A card's properties (SPEC-QUADRO-VIVO §11, LUMI-272): due and time,
  // repeat, reminder, priority, tags, people, estimate. Each is a panel row
  // (`data-prow="field"`: `e` puts the caret in it). Every change is ONE
  // card op through `onmeta`. Lazy chunk (the disclosure starts closed).
  import type { CardView, MetaArgs } from '../../lib/kanban/card-view.ts';
  import { recurLabel } from '../../lib/kanban/card-view.ts';
  import { askNotifyOnFirstReminder } from '../../lib/dates/notify.ts';
  import DateIcon from '../DateIcon.svelte';
  import tk from '../../lib/i18n/catalog/kanban.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tqt from '../../lib/i18n/catalog/quiet.ts';

  interface Props {
    view: CardView;
    editable: boolean;
    today: string;
    onmeta: (m: MetaArgs) => void;
    fmtDate: (d: string) => string;
    dueEl?: HTMLInputElement | null;
    onback: () => void;
    /** Show the empty ones too (`Space v p`, or the `+N` row). */
    all?: boolean;
    /** The `+N` row: open the whole grid. */
    onmore?: () => void;
  }
  let { view, editable, today: _today, onmeta, fmtDate, dueEl = $bindable(null), onback, all = false, onmore }: Props = $props();
  /** The empty ones the closed grid leaves out (reminder, estimate). */
  const hidden = $derived((view.dates.remind ? 0 : 1) + (view.meta.est != null ? 0 : 1));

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
      fieldError = kind === 'tags' ? tk.detail.badTag : tk.detail.badUser;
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
    } else if (e.key === 'Escape') {
      e.preventDefault();
      (e.currentTarget as HTMLElement).blur();
      onback();
    }
  }

</script>

  <div class="kbd-fields cp">
    <label class="kbd-f">
      <span class="kbd-lab"><DateIcon kind="calendar" />{tk.detail.due}</span>
      <span class="kbd-inline">
        <input type="date" bind:this={dueEl} value={meta.due ?? ''} disabled={!editable} onchange={(e) => setField('due', e.currentTarget.value)} aria-label={tk.detail.due} data-testid="kanban-detail-due" />
        <input type="time" value={meta.time ?? ''} disabled={!editable} onchange={(e) => setField('time', e.currentTarget.value)} aria-label={tk.detail.time} />
      </span>
    </label>
    <label class="kbd-f">
      <span class="kbd-lab"><DateIcon kind="repeat" />{tk.detail.repeat}</span>
      <span class="kbd-inline">
        <select value={view.dates.recurrence ?? ''} disabled={!editable} onchange={(e) => setRecur(e.currentTarget.value)} aria-label={tk.detail.repeat} data-testid="kanban-detail-recur">
          <option value="">{tk.detail.noRepeat}</option>
          {#each recurChoices as r (r)}<option value={r}>{recurLabel(r)}</option>{/each}
        </select>
        {#if view.dates.recurrence && !meta.due}<small>{tk.detail.needsDue}</small>{/if}
      </span>
    </label>
    <div class="kbd-f" class:off={!all && !(view.dates.remind)}>
      <span class="kbd-lab"><DateIcon kind="bell" />{tk.detail.reminder}</span>
      <span class="kbd-inline">
        <input type="date" value={remindDate} disabled={!editable} onchange={(e) => setRemind(e.currentTarget.value, remindTime || (meta.time ?? ''))} aria-label={tk.detail.reminderDate} data-testid="kanban-detail-remind" />
        <input type="time" value={remindTime} disabled={!editable || !remindDate} onchange={(e) => setRemind(remindDate, e.currentTarget.value)} aria-label={tk.detail.reminderTime} />
        {#if view.dates.remind && editable}<button type="button" class="ui-btn ghost sm icon" onclick={() => setRemind('', '')} aria-label={tk.detail.removeReminder} title={tk.detail.removeReminder}>×</button>{/if}
      </span>
    </div>
    <div class="kbd-f">
      <span>{tk.detail.priority}</span>
      <div class="ui-seg kbd-prio" role="group" aria-label={tk.detail.priority}>
        <button type="button" class:active={!meta.priority} aria-pressed={!meta.priority} disabled={!editable} onclick={() => setPriority(null)}>—</button>
        {#each ['p1', 'p2', 'p3'] as p (p)}
          <button type="button" class="prio-{p}" class:active={meta.priority === p} aria-pressed={meta.priority === p} disabled={!editable} onclick={() => setPriority(p)}><span class="flag" aria-hidden="true"></span>{p.toUpperCase()}</button>
        {/each}
      </div>
    </div>
    <div class="kbd-f">
      <span>{tk.detail.tags}</span>
      <div class="kbd-tokens">
        {#each meta.tags ?? [] as tag (tag)}
          <span class="kbd-pill">#{tag}{#if editable}<button type="button" aria-label={fmt(tk.detail.removeTag, { tag })} onclick={() => onmeta({ tags: { remove: [tag] } })}>×</button>{/if}</span>
        {/each}
        {#if editable}<input bind:value={tagDraft} onkeydown={(e) => listKey(e, 'tags')} onblur={() => addList('tags')} placeholder={tk.detail.addTag} aria-label={tk.detail.addTag} />{/if}
      </div>
    </div>
    <div class="kbd-f">
      <span>{tk.detail.assignees}</span>
      <div class="kbd-tokens">
        {#each meta.assignees ?? [] as u (u)}
          <span class="kbd-pill user">@{u}{#if editable}<button type="button" aria-label={fmt(tk.detail.removeAssignee, { user: u })} onclick={() => onmeta({ assignees: { remove: [u] } })}>×</button>{/if}</span>
        {/each}
        {#if editable}<input bind:value={userDraft} onkeydown={(e) => listKey(e, 'assignees')} onblur={() => addList('assignees')} placeholder={tk.detail.userPlaceholder} aria-label={tk.detail.addAssignee} />{/if}
      </div>
    </div>
    <label class="kbd-f" class:off={!all && !(meta.est != null)}>
      <span>{tk.detail.estimate}</span>
      <span class="kbd-inline">
        <input class="kbd-est" type="number" min="0" step="0.5" value={meta.est ?? ''} disabled={!editable} onchange={(e) => setField('est', e.currentTarget.value)} aria-label={tk.detail.estimateLabel} />
        <small>{tk.detail.points}</small>
      </span>
    </label>
    {#if !all && hidden && onmore}<button type="button" class="kbd-more" data-prow="action" data-prow-id="props-line" onclick={onmore} data-testid="card-props-more">{plural(tqt.props.more, hidden)}</button>{/if}
    {#if fieldError}<p class="kbd-error" role="alert">{fieldError}</p>{/if}
    {#if meta.created || meta.done}
      <p class="kbd-stamps">
        {#if meta.created}{fmt(tk.detail.created, { date: fmtDate(meta.created) })}{/if}{#if meta.created && meta.done} · {/if}{#if meta.done}{fmt(tk.detail.doneAt, { date: fmtDate(meta.done) })}{/if}
      </p>
    {/if}
  </div>

<style>
  .kbd-fields { display: grid; gap: 2px; flex: 1 0 100%; }
  .kbd-f { display: grid; grid-template-columns: 92px 1fr; align-items: center; gap: 8px; min-height: 30px; padding: 1px 6px; margin: 0 -6px; font-size: var(--text-sm); }
  .kbd-f > span:first-child { color: var(--ink-3); font-size: var(--text-xs); }
  .kbd-lab { display: inline-flex; align-items: center; gap: 5px; }
  .kbd-inline { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .kbd-inline small { color: var(--ink-3); }
  .cp input:not([type='checkbox']), .cp select {
    height: 26px;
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
  .cp input:focus, .cp select:focus { outline: none; border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--ring); }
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
  .kbd-stamps { margin: 0; color: var(--ink-3); font-size: var(--text-xs); }
  .kbd-f.off { display: none; }
  .kbd-more { all: unset; cursor: pointer; justify-self: start; min-height: 26px; padding: 0 6px; margin: 0 -6px; border-radius: 6px; font-size: var(--text-xs); color: var(--ink-3); }
  .kbd-more:hover, .kbd-more:focus-visible, .kbd-more:global(.pd-cur) { color: var(--ink-2); background: var(--tint-hover); }
</style>
