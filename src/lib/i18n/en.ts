// The English catalog: every `catalog/*.en.ts`, in one lazy chunk.
// Imported only by core.svelte.ts (dynamic import) when English is on.

const mods = import.meta.glob<{ default: unknown }>('./catalog/*.en.ts', { eager: true });

const bundle: Record<string, unknown> = {};
for (const [path, mod] of Object.entries(mods)) {
  const name = /\/([^/]+)\.en\.ts$/.exec(path)?.[1];
  if (name) bundle[name] = mod.default;
}

export default bundle;
