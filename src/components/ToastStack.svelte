<script lang="ts">
  // Toast stack (lib/toasts.svelte.ts): bottom-centre, above the status
  // bar. New toasts slide in (toast-in, app.css); the others move up
  // with a spring FLIP; leaving ones fade out. Click dismisses. Polite
  // live region; nothing takes focus.
  import { flip as flipAnim } from 'svelte/animate';
  import { toasts } from '../lib/toasts.svelte.ts';
  import DateIcon from './DateIcon.svelte';
  import tSync from '../lib/i18n/catalog/sync.ts';
  import { motionAllowed, SPRING, springEase as ease } from '../lib/motion.ts';

  interface Props {
    /** Distance from the bottom of the viewport (px). */
    bottom?: number;
  }
  const { bottom = 40 }: Props = $props();

  const glideEase = (t: number) => ease(SPRING.glide.points, t);
  const dur = (ms: number) => (motionAllowed() ? ms : 0);
  // Motion v2: a toast SPRINGS up from below the status bar (bouncy:
  // y 44 → 0 with a 16 % overshoot, scale .82 → 1) and the stack makes
  // room with a glide FLIP — the others are pushed, overshoot, settle.
  function springUp(_node: Element, { y = 44, scale = 0.82 }: { y?: number; scale?: number } = {}) {
    return {
      duration: dur(SPRING.bouncy.ms),
      css: (t: number) => {
        const p = ease(SPRING.bouncy.points, t);
        return `opacity: ${Math.min(1, t * 3)}; transform: translateY(${((1 - p) * y).toFixed(2)}px) scale(${(scale + (1 - scale) * p).toFixed(4)})`;
      },
    };
  }
  function dropOut(_node: Element) {
    return {
      duration: dur(160),
      css: (t: number) => `opacity: ${t}; transform: translateY(${((1 - t) * 14).toFixed(2)}px) scale(${(0.92 + 0.08 * t).toFixed(4)})`,
    };
  }
</script>

<div class="toast-stack" style="bottom: {bottom}px" role="status" aria-live="polite" data-testid="toast-stack">
  {#each toasts.list as t (t.id)}
    <div class="toast-item" animate:flipAnim={{ duration: dur(SPRING.glide.ms), easing: glideEase }} in:springUp out:dropOut>
      {#if t.actions}
        {@const acts = t.actions}
        <div class="toast {t.tone} with-action multi" data-testid="toast" role="group" aria-label={t.text}>{#if t.icon}<span class="tone-ic"><DateIcon kind={t.icon} size={13} /></span>{:else}<span class="tone-dot" aria-hidden="true"></span>{/if}<span class="toast-text">{t.text}</span><span class="toast-actions">{#each acts as a (a.label)}<button
              type="button"
              class="toast-action"
              data-testid="toast-action"
              onclick={() => {
                toasts.dismiss(t.id);
                a.run();
              }}
            >{a.label}</button>{/each}<button type="button" class="toast-action ghost" onclick={() => toasts.dismiss(t.id)} aria-label={tSync.toast.dismiss}>×</button></span></div>
      {:else if t.action}
        {@const action = t.action}
        <!-- A toast with an action ("Desfazer") is not itself a button. -->
        <div class="toast {t.tone} with-action" data-testid="toast"><span class="tone-dot" aria-hidden="true"></span><span>{t.text}</span><button
            type="button"
            class="toast-action"
            data-testid="toast-action"
            onclick={() => {
              toasts.dismiss(t.id);
              action.run();
            }}
          >{action.label}</button></div>
      {:else}
        <button
          type="button"
          class="toast {t.tone}"
          data-testid="toast"
          onclick={() => toasts.dismiss(t.id)}
          title={tSync.toast.dismiss}
        ><span class="tone-dot" aria-hidden="true"></span>{t.text}</button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .toast-stack {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    z-index: 420;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    pointer-events: none;
    max-width: min(520px, calc(100vw - 32px));
  }
  .toast-item { display: flex; justify-content: center; max-width: 100%; }
  .toast {
    pointer-events: auto;
    max-width: 100%;
    padding: 6px 14px;
    border: 1px solid var(--hairline);
    border-radius: 999px;
    background: var(--glass-bg-strong);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    color: var(--color-text);
    box-shadow: var(--elev-3), var(--edge-light);
    font-size: var(--text-xs);
    font-family: var(--font-ui);
    text-align: center;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  /* A phone shows the whole sentence. */
  @media (max-width: 720px) { .toast { white-space: normal; border-radius: 16px; } }
  .toast { display: inline-flex; align-items: center; gap: 8px; transition: transform var(--spring-snappy-ms) var(--spring-snappy); }
  .toast:hover { transform: translateY(-1px); }
  .toast:active { transform: scale(0.97); }
  /* Tone: a small dot, never a whole coloured slab; an error shakes once. */
  .tone-ic { flex: none; display: inline-flex; color: var(--accent-ink, var(--accent)); }
  .tone-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 8px var(--accent-glow); animation: pop-in var(--spring-bouncy-ms) var(--spring-bouncy) 80ms both; }
  .toast.warn { border-color: color-mix(in oklch, var(--color-warning) 40%, transparent); }
  .toast.warn .tone-dot { background: var(--color-warning); box-shadow: 0 0 8px color-mix(in oklch, var(--color-warning) 60%, transparent); }
  .toast.error { border-color: color-mix(in oklch, var(--color-error) 45%, transparent); animation: shake 360ms var(--ease) 120ms both; }
  .toast.error .tone-dot { background: var(--color-error); box-shadow: 0 0 8px color-mix(in oklch, var(--color-error) 60%, transparent); }
  /* A toast with an action (headless write → "Desfazer"): not a button itself. */
  .toast.with-action { cursor: default; padding-right: 6px; }
  .toast.with-action:hover, .toast.with-action:active { transform: none; }
  .toast-action {
    flex: none;
    padding: 2px 10px;
    border: 1px solid var(--hairline);
    border-radius: 999px;
    background: transparent;
    color: var(--accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .toast-action:hover { background: color-mix(in oklch, var(--accent) 12%, transparent); }
  .toast-action:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .toast.multi { flex-wrap: wrap; row-gap: 6px; }
  .toast-actions { display: inline-flex; flex-wrap: wrap; gap: 4px; }
  .toast-action.ghost { color: var(--ink-3); border-color: transparent; }
</style>
