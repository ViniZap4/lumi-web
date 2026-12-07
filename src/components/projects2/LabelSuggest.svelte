<script lang="ts">
  // `#tag` completion under a text input (the filter bar and the capture
  // line, SPEC-PROJECTS-V2 §6.1): the known tags that continue the token at
  // the caret. Tab takes the first (or the one chosen with ↑ ↓ and ⏎); Esc
  // closes it. The input keeps its own keys otherwise.
  import { applyCompletion, completeLabel, labelStyle, type Completion } from '../../lib/projects2/labels.ts';
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import t from '../../lib/i18n/catalog/p21.ts';

  interface Props {
    input: HTMLInputElement | null;
    known: readonly string[];
    reg: IssueRegistry | null;
    onapply: (text: string) => void;
    /** Open upwards (the capture line sits at the bottom). */
    above?: boolean;
  }
  const { input, known, reg, onapply, above = false }: Props = $props();

  let comp = $state<Completion | null>(null);
  let sel = $state(-1);
  let dismissed = false;

  function refresh(): void {
    if (!input) return void (comp = null);
    const c = dismissed ? null : completeLabel(input.value, input.selectionStart ?? input.value.length, known);
    if (c?.items.join('|') !== comp?.items.join('|')) sel = -1;
    comp = c;
  }

  function take(label: string): void {
    if (!input || !comp) return;
    const r = applyCompletion(input.value, comp, label);
    input.value = r.text;
    input.setSelectionRange(r.caret, r.caret);
    onapply(r.text);
    comp = null;
    input.focus();
  }

  $effect(() => {
    const el = input;
    void known;
    if (!el) return;
    const typed = (e: Event): void => {
      if (e instanceof KeyboardEvent && ['Escape', 'Tab', 'ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
      dismissed = false;
      refresh();
    };
    const keydown = (e: KeyboardEvent): void => {
      if (!comp) return;
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        take(comp.items[Math.max(0, sel)]);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const n = comp.items.length;
        sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      } else if (e.key === 'Enter' && sel >= 0) {
        e.preventDefault();
        e.stopPropagation();
        take(comp.items[sel]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismissed = true;
        comp = null;
      }
    };
    const blur = (): void => {
      comp = null;
      dismissed = false;
    };
    el.addEventListener('keyup', typed);
    el.addEventListener('click', typed);
    el.addEventListener('input', typed);
    el.addEventListener('keydown', keydown, true);
    el.addEventListener('blur', blur);
    return () => {
      el.removeEventListener('keyup', typed);
      el.removeEventListener('click', typed);
      el.removeEventListener('input', typed);
      el.removeEventListener('keydown', keydown, true);
      el.removeEventListener('blur', blur);
    };
  });
</script>

{#if comp}
  <ul class="ls" class:above role="listbox" aria-label={t.tags.suggest} data-testid="label-suggest">
    {#each comp.items as it, i (it)}
      <li role="option" aria-selected={i === sel}>
        <button type="button" class:sel={i === sel} style={labelStyle(reg, it)} tabindex="-1" onmousedown={(e) => { e.preventDefault(); take(it); }}>#{it}</button>
      </li>
    {/each}
    <li class="hint" aria-hidden="true"><kbd>Tab</kbd></li>
  </ul>
{/if}

<style>
  .ls { position: absolute; z-index: 5; left: var(--sp-5, 24px); top: 100%; margin: 2px 0 0; padding: 4px; list-style: none; display: flex; gap: 4px; align-items: center; background: var(--surface-1); border: 1px solid var(--hairline); border-radius: var(--radius); box-shadow: var(--shadow-2, 0 6px 18px rgb(0 0 0 / 0.18)); }
  .ls.above { top: auto; bottom: 100%; margin: 0 0 2px; }
  .ls button { all: unset; cursor: pointer; font-size: var(--text-xs); padding: 1px 8px; border-radius: 8px; color: var(--tag, var(--ink-2)); background: color-mix(in oklch, var(--tag, var(--ink-3)) 14%, transparent); }
  .ls button.sel, .ls button:hover { box-shadow: 0 0 0 1px var(--accent); }
  .hint { font-size: 10px; color: var(--ink-3); }
</style>
