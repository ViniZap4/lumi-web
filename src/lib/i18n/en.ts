// The English catalog: every `catalog/*.en.ts`, in one lazy chunk.
// Imported only by core.svelte.ts (dynamic import) when English is on.

// Only the default exports: a module object for each area is weight for nothing.
const mods = import.meta.glob<unknown>('./catalog/*.en.ts', { eager: true, import: 'default' });

const bundle: Record<string, unknown> = {};
for (const [path, messages] of Object.entries(mods)) {
  // './catalog/<name>.en.ts'
  bundle[path.slice(10, -6)] = messages;
}

export default bundle;
