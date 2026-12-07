<script lang="ts">
  // The type glyph of a note, file, folder, book or issue (lib/icons.ts,
  // SPEC-NAVEGACAO §6). `kind` takes the legacy names (`markdown`,
  // `canvas`, `kanban`, `folder`) and every registry id. The shell's own
  // glyphs are inline; the rest arrive in one lazy chunk on first use.
  // Decorative: the row's text names the type.
  import { coreIcon, legacyIconId, loadMoreIcons, type IconDef } from '../lib/icons.ts';

  interface Props {
    kind: string;
    size?: number;
    /** A tone for issue types / overview projects (a CSS colour). */
    tone?: string | null;
  }
  const { kind, size = 14, tone = null }: Props = $props();
  const id = $derived(legacyIconId(kind));
  let more = $state.raw<Partial<Record<string, IconDef>> | null>(null);
  const d = $derived(coreIcon(id) ?? more?.[id] ?? null);
  $effect(() => {
    if (!coreIcon(id) && !more) void loadMoreIcons().then((m) => (more = m));
  });
</script>

<svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" data-kind={kind} data-icon={id} class="note-icon" style={tone ? `color: ${tone}` : undefined}>
  {#if d}
    <path d={d.path} fill={d.fill ? 'currentColor' : 'none'} fill-opacity={d.fill ? 0.18 : undefined} stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray={d.dash ? '2 1.6' : undefined}/>
    {#if d.corner === 'sync'}
      <circle cx="12.6" cy="12.6" r="2.4" fill="var(--surface-1, #fff)" stroke="currentColor" stroke-width="1.1"/><path d="M11.7 12.6h1.8" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
    {:else if d.corner === 'mirror'}
      <circle cx="12.6" cy="12.6" r="2.4" fill="var(--surface-1, #fff)" stroke="currentColor" stroke-width="1.1"/><path d="M12.6 11.4v2.4" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-dasharray="0.9 0.9"/>
    {/if}
  {/if}
</svg>
