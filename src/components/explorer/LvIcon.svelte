<script lang="ts">
  // The explorer's level glyphs: shelf (Livros), book, folder. 16-unit
  // grid, currentColor.
  const { kind, px = 13 }: { kind: 'shelf' | 'book' | 'folder'; px?: number } = $props();
  const D = {
    shelf: 'M2.5 13.5h11M4 13.5V4h2.2v9.5M6.2 13.5V3h2.2v10.5M9.2 13.4l1.9-9 2.1.45-1.9 9',
    book: 'M3 2.75h7.5a1.5 1.5 0 0 1 1.5 1.5v9H4.5A1.5 1.5 0 0 1 3 11.75z M3 11.75a1.5 1.5 0 0 1 1.5-1.5H12',
    folder: 'M1.75 4.25a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.75h5a1.5 1.5 0 0 1 1.5 1.5v6.25a1.5 1.5 0 0 1-1.5 1.5h-9.5a1.5 1.5 0 0 1-1.5-1.5z',
  };
</script>

<svg class="lv-ic lv-{kind}" viewBox="0 0 16 16" width={px} height={px} aria-hidden="true">
  <path d={D[kind]} fill="none" stroke="currentColor" stroke-width={kind === 'shelf' ? 1.25 : 1.3} stroke-linejoin="round" stroke-linecap={kind === 'shelf' ? 'round' : undefined} />
</svg>

<style>
  .lv-ic { flex: none; vertical-align: -2px; }
</style>
