// What a reload would lose: forms that were changed and not saved, which say
// so themselves, and writes that are on their way (lib/reload-offer.ts).

const checks = new Set<() => boolean>();
const writes = new Set<Promise<unknown>>();
let failures = 0;

/** A view says whether it holds something unsaved; returns the undo (for an
 *  $effect). Its fields carry `data-no-draft`, so they are not asked twice. */
export function holdUnsaved(f: () => boolean): () => void {
  checks.add(f);
  return () => void checks.delete(f);
}
export const hasUnsaved = (): boolean => [...checks].some((f) => f());

/** A write on its way; `ok`: whether its answer means that it was saved. */
export function saving<T>(p: Promise<T>, ok: (v: T) => boolean = () => true): Promise<T> {
  const done = (saved: boolean): void => {
    writes.delete(p);
    if (!saved) failures++;
  };
  writes.add(p);
  p.then((v) => done(ok(v)), () => done(false));
  return p;
}
export const isSaving = (): boolean => writes.size > 0;

/** Waits until no write is on its way, up to `ms`. */
export async function saved(ms: number): Promise<'saved' | 'failed' | 'late'> {
  const before = failures;
  const end = Date.now() + ms;
  // Twice in a row: one write may be the step before another.
  for (let quiet = 0; quiet < 2; quiet = writes.size ? 0 : quiet + 1) {
    if (Date.now() >= end) return 'late';
    await new Promise((r) => setTimeout(r, 50));
  }
  return failures > before ? 'failed' : 'saved';
}
