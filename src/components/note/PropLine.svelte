<script lang="ts" module>
  import { animate, motionAllowed, SPRING } from '../../lib/motion.ts';

  /** The open grid's rows enter on snappy: opacity and a 4 px rise,
   *  staggered 16 ms, at most 6 staggered (Reduce Motion: a dissolve). */
  export function gridIn(node: HTMLElement): void {
    if (!motionAllowed()) return void node.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 100 });
    [...node.children].forEach((el, i) => animate(el, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], SPRING.snappy.ms, SPRING.snappy.easing, Math.min(i, 6) * 16));
  }

  let ctx: CanvasRenderingContext2D | null | undefined;
  /** Text width in px in the line's font (one canvas, measured on resize). */
  function textWidth(s: string, font: string): number {
    ctx ??= typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    if (!ctx) return s.length * 7;
    ctx.font = font;
    return Math.ceil(ctx.measureText(s).width);
  }
</script>

<script lang="ts">
  // The properties line (docs/SPEC-QUADRO-VIVO.md §11.1): one quiet line
  // under the title, closed by default everywhere. `compose` (lib/notaline)
  // picks the items; the line measures them once per resize and `fit`
  // drops the low-rank ones into `+N`. A click on an item opens the grid
  // with that row's editor; a click elsewhere opens the grid.
  import { fit, type Item, type Line } from '../../lib/notaline.ts';
  import { shortDayLabel } from '../../lib/date-chips.ts';
  import { toneVar } from '../../lib/tones.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tn from '../../lib/i18n/catalog/quiet.ts';

  interface Props {
    line: Line;
    today: string;
    /** A status id's name and CSS colour (the stage tone). */
    status: (id: string) => { name: string; color: string };
    /** Every set property's key and label (the `+N` tooltip names the hidden ones). */
    keys: readonly { key: string; label: string }[];
    /** The task split for the progress segments. */
    tasks?: { done: number; doing: number; total: number };
    /** A panel row (`j`/`k`, `Enter` opens the grid). */
    row?: boolean;
    onopen: (key: string | null) => void;
  }
  const { line, today, status, keys, tasks, row = false, onopen }: Props = $props();

  let el = $state<HTMLElement | null>(null);
  let width = $state(0);
  const segs = $derived(Math.min(5, Math.max(3, tasks?.total ?? 0)));

  function text(it: Item): string {
    switch (it.kind) {
      case 'status': {
        const n = status(String(it.value)).name;
        return n.length > 24 ? n.slice(0, 23) + '…' : n;
      }
      case 'priority':
        return it.value;
      case 'assignee':
        return `@${it.value[0]}${it.value.length > 1 ? ` +${it.value.length - 1}` : ''}`;
      case 'tags':
        return it.value.map((t) => '#' + t).join(' ');
      case 'date': {
        const d = shortDayLabel(it.value, today);
        return fmt(it.key === 'due' ? (it.overdue ? tn.props.overdue : tn.props.due) : it.key === 'target' ? tn.props.target : tn.props.start, { d });
      }
      case 'progress':
        return `${it.done}/${it.total}`;
      case 'late':
        return plural(tn.props.late, it.n);
    }
  }

  const shown = $derived.by(() => {
    if (!line.items.length && !line.more) return null;
    const font = el ? getComputedStyle(el).font : '12.5px system-ui';
    const w = (s: string) => textWidth(s, font);
    const items = line.items.map((it) => ({ w: w(text(it)) + (it.kind === 'status' ? 12 : it.kind === 'progress' ? segs * 8 + 4 : 0), drop: it.drop, prop: it.prop }));
    // 12 px: the line's own padding.
    const f = width ? fit(items, w('·') + 12, width - 12, line.more, (n) => w(`+${n}`)) : { kept: line.items.map((_, i) => i), more: line.more, clipped: false };
    const kept = new Set(f.kept.map((i) => line.items[i]).flatMap((it) => ('key' in it ? [it.key] : [])));
    const hidden = keys.filter((k) => !kept.has(k.key) && k.key !== 'type').map((k) => k.label);
    return { items: f.kept.map((i) => line.items[i]), more: f.more, clipped: f.clipped, hidden };
  });
  const seg = (i: number): string => {
    const t = tasks;
    if (!t?.total) return '';
    return i < Math.round((t.done * segs) / t.total) ? 'd' : i < Math.round(((t.done + t.doing) * segs) / t.total) ? 'g' : '';
  };
  function pick(e: MouseEvent, key: string | null): void {
    e.stopPropagation();
    onopen(key);
  }
</script>

<div class="plw" bind:clientWidth={width}>
  {#if shown}
    <button type="button" class="pl" class:clip={shown.clipped} bind:this={el} data-prow={row ? 'action' : undefined} data-prow-id={row ? 'props-line' : undefined} title={tn.props.line} onclick={(e) => pick(e, null)} data-testid="prop-line">
      {#each shown.items as it, i (i)}
        {#if i}<span class="sep" aria-hidden="true">·</span>{/if}
        {@const key = 'key' in it ? it.key : null}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <span class="it {it.kind}" class:warn={(it.kind === 'date' && it.overdue) || it.kind === 'late'} style={it.kind === 'status' ? `--tone: ${status(String(it.value)).color}` : it.kind === 'priority' ? `--tone: ${toneVar(it.tone)}` : undefined} onclick={(e) => pick(e, key)} data-key={key}>
          {#if it.kind === 'status'}<i class="dot" aria-hidden="true"></i>{/if}
          {#if it.kind === 'progress'}<span class="bar" aria-hidden="true">{#each { length: segs } as _, k (k)}<i class={seg(k)}></i>{/each}</span>{/if}{text(it)}
        </span>
      {/each}
      {#if shown.more}{#if shown.items.length}<span class="sep" aria-hidden="true">·</span>{/if}<span class="it more" title={shown.hidden.join(', ')}>+{shown.more}</span>{/if}
    </button>
  {/if}
</div>

<style>
  .plw { min-width: 0; }
  .pl { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; max-width: 100%; height: 20px; padding: 0 6px; margin: 0 -6px; white-space: nowrap; overflow: hidden; border-radius: 6px; font-size: 12.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; transition: color var(--dur-tap, 90ms) var(--ease, ease-out), background-color var(--dur-tap, 90ms) var(--ease, ease-out); }
  .pl:hover, .pl:focus-visible { color: var(--ink-2); }
  .pl:global(.pd-cur) { color: var(--ink-2); }
  .pl.clip::after { content: '…'; }
  .sep { margin: 0 6px; color: color-mix(in oklch, var(--ink-3) 55%, transparent); }
  .it { display: inline-flex; align-items: center; }
  .status, .priority { color: var(--tone); }
  .warn { color: var(--color-warning); }
  .dot { width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; background: var(--tone); }
  .bar { display: inline-flex; gap: 2px; margin-right: 6px; }
  .bar i { width: 6px; height: 4px; border-radius: 2px; background: color-mix(in oklch, var(--ink-3) 35%, transparent); }
  .bar i.d { background: var(--ok); }
  .bar i.g { background: var(--color-accent, var(--accent)); }
</style>
