<script lang="ts">
  // Roadmap v2 (SPEC-NAVEGACAO-PROJETOS §2 view `5`, wave N4): releases as
  // diamonds, cycles as bands, dated issues as bars, a today line. The
  // keyboard cursor is the project view's shared cursor (it stops on a bar);
  // this view draws it, reveals it and reports clicks. Lazy chunk: loaded
  // only when the Roadmap is shown. Pure layout from lib/projects2/roadmap.ts.
  import { untrack } from 'svelte';
  import { scaleOf, ticksOf, dayOf, type RoadBar, type RoadModel, type Zoom } from '../../lib/projects2/roadmap.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import tc from '../../lib/i18n/catalog/common.ts';

  interface Props {
    model: RoadModel;
    cur: string | null;
    zoom: Zoom;
    fresh: ReadonlySet<string>;
    label: string;
    onpick: (id: string) => void;
    onopen: (id: string) => void;
  }
  const { model, cur, zoom, fresh, label, onpick, onopen }: Props = $props();

  const LABEL_W = 240;
  const ROW_H = 30;
  let el = $state<HTMLDivElement | null>(null);

  const scale = $derived(scaleOf(model, zoom));
  const ticks = $derived(ticksOf(scale, zoom));
  const today = $derived(dayOf(model.today) ?? scale.from);
  const MONTHS = $derived(tc.date.monthsShort);
  const tickLabel = (k: { dom: number; month: number; year: number }): string =>
    zoom === 'weeks' ? fmt(tc.date.dayMonth, { d: k.dom, month: MONTHS[k.month] }) : k.month === 0 ? `${MONTHS[0]} ${k.year}` : MONTHS[k.month];
  const iso = (d: number | null): string => {
    if (d === null) return '';
    const x = new Date(d * 86_400_000);
    return fmt(tc.date.dayMonth, { d: x.getUTCDate(), month: MONTHS[x.getUTCMonth()] });
  };

  function tone(b: RoadBar): string {
    if (b.kind === 'release') {
      if (b.status === 'released') return 'var(--ok)';
      return b.end !== null && b.end < today ? 'var(--color-warning)' : 'var(--accent)';
    }
    if (b.category === 'done') return 'var(--ok)';
    if (b.category === 'canceled') return 'var(--ink-3)';
    if (b.category === 'active') return 'var(--accent)';
    if (b.end !== null && b.end < today) return 'var(--color-warning)';
    return 'var(--ink-3)';
  }

  function title(b: RoadBar): string {
    const when = b.start === null ? t.roadmap.undated : b.start === b.end ? iso(b.start) : `${iso(b.start)} → ${iso(b.end)}`;
    if (b.kind === 'release') return `${fmt(t.roadmap.release, { done: b.done ?? 0, total: b.total ?? 0 })} · ${when}`;
    return `${b.key ? b.key + ' · ' : ''}${b.title} · ${when}`;
  }

  /** Bring a bar into view: its row (nearest) and its span on the time axis. */
  export function reveal(id: string): void {
    const s = el;
    if (!s) return;
    const i = model.bars.findIndex((b) => b.id === id);
    if (i < 0) return;
    const behavior: ScrollBehavior = motionAllowed() ? 'smooth' : 'auto';
    const top = HEAD_H + i * ROW_H;
    let y = s.scrollTop;
    if (top < s.scrollTop + HEAD_H) y = top - HEAD_H;
    else if (top + ROW_H > s.scrollTop + s.clientHeight) y = top + ROW_H - s.clientHeight;
    const b = model.bars[i];
    let x = s.scrollLeft;
    if (b.start !== null && b.end !== null) {
      const view = s.clientWidth - LABEL_W;
      const a = scale.x(b.start);
      const e = scale.x(b.end + 1);
      if (a < s.scrollLeft || e > s.scrollLeft + view) x = e - a > view ? a - 24 : a - Math.max(24, (view - (e - a)) / 3);
    }
    s.scrollTo({ top: Math.max(0, y), left: Math.max(0, x), behavior });
  }

  /** `t`: today a third of the way in. */
  export function scrollToday(): void {
    if (!el) return;
    el.scrollTo({ left: Math.max(0, scale.x(today) - (el.clientWidth - LABEL_W) / 3), behavior: motionAllowed() ? 'smooth' : 'auto' });
  }

  /** Rows per screen (`Ctrl-d` / `Ctrl-u`). */
  export function page(): number {
    return Math.max(1, Math.floor(((el?.clientHeight ?? 300) - HEAD_H) / ROW_H / 2));
  }

  const HEAD_H = 44;

  // First paint and every zoom: the cursor bar, else today, in view.
  let placed = '';
  $effect(() => {
    void zoom;
    void el;
    untrack(() => {
      if (!el || placed === zoom) return;
      placed = zoom;
      if (cur && model.bars.some((b) => b.id === cur)) reveal(cur);
      else scrollToday();
    });
  });
</script>

<div class="rm" role="listbox" tabindex="-1" aria-label={label} aria-activedescendant={cur ? 'p2-rm-' + cur : undefined} data-testid="p2-roadmap" data-zoom={zoom}>
  <div class="rm-scroll" bind:this={el}>
    <div class="rm-grid" style="width: {LABEL_W + scale.width}px; --lw: {LABEL_W}px; --rh: {ROW_H}px; --hh: {HEAD_H}px">
      <div class="rm-head">
        <div class="rm-corner">{zoom === 'weeks' ? t.roadmap.weeks : t.roadmap.months}</div>
        <div class="rm-axis" style="width: {scale.width}px">
          {#each ticks as k (k.day)}<span class="rm-tick" class:major={k.major} style="left: {k.x}px">{tickLabel(k)}</span>{/each}
          {#each model.bands as c (c.path)}
            <span class="rm-band" class:active={c.status === 'active'} class:closed={c.status === 'closed'} style="left: {scale.x(c.start)}px; width: {(c.end - c.start + 1) * scale.ppd}px" title={`${fmt(t.roadmap.cycle, { title: c.title })} · ${iso(c.start)} → ${iso(c.end)}`}>{c.title}</span>
          {/each}
        </div>
      </div>
      <div class="rm-rows" style="height: {model.bars.length * ROW_H}px">
        <div class="rm-grid-lines" aria-hidden="true" style="left: var(--lw); width: {scale.width}px">
          {#each model.bands as c (c.path)}<span class="rm-bandbg" class:active={c.status === 'active'} style="left: {scale.x(c.start)}px; width: {(c.end - c.start + 1) * scale.ppd}px"></span>{/each}
          {#each ticks as k (k.day)}<span class="rm-vl" class:major={k.major} style="left: {k.x}px"></span>{/each}
          <span class="rm-today" style="left: {scale.x(today) + scale.ppd / 2}px" title={t.roadmap.today}></span>
        </div>
        {#each model.bars as b, i (b.id)}
          <div class="rm-row" class:cur={cur === b.id} class:fresh={fresh.has(b.id)} id={'p2-rm-' + b.id} role="option" aria-selected={cur === b.id} style="top: {i * ROW_H}px" data-path={b.id}>
            <button type="button" tabindex="-1" class="rm-lab" style="padding-left: {10 + b.depth * 14}px" title={title(b)} onclick={() => onpick(b.id)} ondblclick={() => onopen(b.id)}>
              {#if b.kind === 'release'}<span class="rm-dia-i" style="color: {tone(b)}" aria-hidden="true">◆</span>{:else if b.key}<span class="rm-key">{b.key}</span>{/if}
              <span class="rm-t" class:done={b.category === 'done' || b.category === 'canceled'}>{b.title}</span>
            </button>
            {#if b.start !== null && b.end !== null}
              {#if b.kind === 'release'}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <span class="rm-dia" role="presentation" style="left: calc(var(--lw) + {scale.x(b.start) + scale.ppd / 2}px); background: {tone(b)}" title={title(b)} onclick={() => onpick(b.id)} ondblclick={() => onopen(b.id)}></span>
              {:else}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <span class="rm-bar" role="presentation" style="left: calc(var(--lw) + {scale.x(b.start)}px); width: {Math.max(scale.ppd, (b.end - b.start + 1) * scale.ppd)}px; --c: {tone(b)}" title={title(b)} onclick={() => onpick(b.id)} ondblclick={() => onopen(b.id)}></span>
              {/if}
            {:else}
              <span class="rm-undated" style="left: calc(var(--lw) + 8px)">{t.roadmap.undated}</span>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .rm { flex: 1; min-height: 0; display: flex; flex-direction: column; outline: none; }
  .rm-scroll { flex: 1; min-height: 0; overflow: auto; position: relative; overscroll-behavior: contain; }
  .rm-grid { position: relative; min-height: 100%; }
  .rm-head { position: sticky; top: 0; z-index: 3; display: flex; height: var(--hh); background: var(--surface-0); border-bottom: 1px solid var(--hairline); }
  .rm-corner { position: sticky; left: 0; z-index: 4; flex: none; width: var(--lw); box-sizing: border-box; padding: 6px 12px; font-size: var(--text-xs); color: var(--ink-3); background: var(--surface-0); border-right: 1px solid var(--hairline); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .rm-axis { position: relative; flex: none; height: 100%; }
  .rm-tick { position: absolute; top: 4px; padding-left: 4px; font-size: 10px; color: var(--ink-3); white-space: nowrap; border-left: 1px solid var(--hairline); }
  .rm-tick.major { color: var(--ink-2); }
  .rm-band { position: absolute; bottom: 4px; height: 16px; box-sizing: border-box; padding: 0 6px; border-radius: 4px; font-size: 10px; line-height: 16px; color: var(--ink-2); background: var(--surface-2); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .rm-band.active { background: var(--accent-wash); color: var(--ink-1); }
  .rm-band.closed { color: var(--ink-3); }
  .rm-rows { position: relative; }
  .rm-grid-lines { position: absolute; top: 0; bottom: 0; pointer-events: none; }
  .rm-vl { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--hairline); opacity: 0.5; }
  .rm-vl.major { opacity: 1; }
  .rm-bandbg { position: absolute; top: 0; bottom: 0; background: color-mix(in oklch, var(--surface-2) 45%, transparent); }
  .rm-bandbg.active { background: color-mix(in oklch, var(--accent-wash) 60%, transparent); }
  .rm-today { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--color-error, var(--accent)); opacity: 0.7; }
  .rm-row { position: absolute; left: 0; right: 0; height: var(--rh); }
  .rm-row.cur { background: color-mix(in oklch, var(--accent-wash) 55%, transparent); box-shadow: inset 2px 0 0 var(--accent); }
  .rm-row.fresh .rm-bar { box-shadow: 0 0 0 2px var(--accent-wash); }
  .rm-lab { all: unset; box-sizing: border-box; position: sticky; left: 0; z-index: 2; display: flex; align-items: center; gap: 6px; width: var(--lw); height: 100%; padding-right: 8px; cursor: pointer; font-size: var(--text-sm); color: var(--ink-1); background: var(--surface-0); border-right: 1px solid var(--hairline); }
  .rm-row.cur .rm-lab { background: var(--accent-wash); }
  .rm-lab:focus-visible { box-shadow: var(--focus-ring); }
  .rm-key { flex: none; font-family: var(--font-mono); font-size: 11px; color: var(--ink-3); }
  .rm-t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .rm-t.done { color: var(--ink-3); }
  .rm-dia-i { flex: none; font-size: 11px; }
  .rm-bar { position: absolute; top: 8px; height: 14px; border-radius: 7px; cursor: pointer; background: color-mix(in oklch, var(--c) 35%, transparent); border: 1px solid var(--c); box-sizing: border-box; transition: left 180ms var(--ease-out, ease-out), width 180ms var(--ease-out, ease-out); }
  .rm-row.cur .rm-bar { background: color-mix(in oklch, var(--c) 60%, transparent); box-shadow: 0 0 0 2px var(--accent-wash); }
  .rm-dia { position: absolute; top: 9px; width: 12px; height: 12px; margin-left: -6px; transform: rotate(45deg); border-radius: 2px; cursor: pointer; transition: left 180ms var(--ease-out, ease-out); }
  .rm-row.cur .rm-dia { box-shadow: 0 0 0 3px var(--accent-wash); }
  .rm-undated { position: absolute; top: 7px; font-size: var(--text-xs); color: var(--ink-3); }
  :global(.p2-calm) .rm-bar, :global(.p2-calm) .rm-dia { transition: none; }
  @media (prefers-reduced-motion: reduce) {
    .rm-bar, .rm-dia { transition: none; }
  }
</style>
