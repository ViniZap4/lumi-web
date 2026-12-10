<script lang="ts">
  // A stage's status icon (SPEC-QUADRO-VIVO §3): the status-icon family of
  // the task markers (dashed circle, circle, half, cross, check), drawn in
  // the stage's tone through currentColor. Not a kind icon.
  interface Props {
    icon: 'dashed' | 'circle' | 'half' | 'cross' | 'check';
    size?: number;
  }
  const { icon, size = 15 }: Props = $props();
</script>

<svg class="stage-icon" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
  {#if icon === 'dashed'}
    <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.4 2.2" />
  {:else if icon === 'check'}
    <circle cx="8" cy="8" r="7" fill="currentColor" />
    <path d="M5 8.3 L7.1 10.3 L11 6" fill="none" stroke="var(--surface-0)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
  {:else}
    <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
    {#if icon === 'half'}<path d="M8 3.2 A4.8 4.8 0 0 1 8 12.8 Z" fill="currentColor" />{/if}
    {#if icon === 'cross'}<path d="M5.8 5.8 L10.2 10.2 M10.2 5.8 L5.8 10.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />{/if}
  {/if}
</svg>

<style>
  .stage-icon { flex: none; display: inline-block; vertical-align: -2px; }
</style>
