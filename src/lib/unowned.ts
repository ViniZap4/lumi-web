// `{ scope: ms }`: when a start of this app first met text of an account it
// does not know. The account may be signed in in another tab only, so its
// text is not anybody's yet: lib/conv-sweep.ts `sweepConvLocal`.

const UNOWNED = 'lumi.conv.unowned';

export function unowned(): Record<string, number> {
  try {
    const o = JSON.parse(localStorage.getItem(UNOWNED) ?? '{}') as Record<string, number> | null;
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}
/** Throws when the storage does: then nothing is counted. */
export function setUnowned(next: Record<string, number>): void {
  if (Object.keys(next).length) localStorage.setItem(UNOWNED, JSON.stringify(next));
  else localStorage.removeItem(UNOWNED);
}
/** Its account signed in, wrote or signed out here: nothing to count. */
export function claim(scope: string): void {
  const { [scope]: was, ...rest } = unowned();
  if (was == null) return;
  try {
    setUnowned(rest);
  } catch {
    /* storage unavailable */
  }
}
