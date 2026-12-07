// Hint mode (Vimium-style): label every visible clickable thing with a
// short home-row code; typing the code clicks it. Pure label maths +
// a DOM collector.

/** SPEC-NAVEGACAO §3.4: home row first, none a key one types by mistake. */
export const HINT_ALPHABET = 'sadfjklewcmpgh';
export const HINT_MAX = 14 + 13 * 14;

/**
 * `n` prefix-free labels (n capped at 196). Up to 14 targets get single
 * letters; beyond that the last `p = ceil((n - 14) / 13)` letters turn
 * into two-letter prefixes and the first `14 - p` stay single, given to
 * the first targets (the focused pane's content). Vectors:
 * spec/vectors/hints/labels.json.
 */
export function hintLabels(n: number, alphabet = HINT_ALPHABET): string[] {
  const k = alphabet.length;
  n = Math.min(Math.max(0, n), k + (k - 1) * k);
  if (n <= k) return Array.from(alphabet).slice(0, n);
  const p = Math.ceil((n - k) / (k - 1));
  const out = Array.from(alphabet).slice(0, k - p);
  for (const pre of Array.from(alphabet).slice(k - p)) {
    for (const c of alphabet) {
      if (out.length === n) return out;
      out.push(pre + c);
    }
  }
  return out;
}

/** Labels still matching the typed prefix; `hit` when exactly one
 *  label equals it. */
export function filterHints(labels: readonly string[], typed: string): { live: number[]; hit: number | null } {
  const live: number[] = [];
  let hit: number | null = null;
  labels.forEach((l, i) => {
    if (l.startsWith(typed)) live.push(i);
    if (l === typed) hit = i;
  });
  return { live, hit };
}

export const HINT_SELECTOR =
  '[data-hint-target], a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), textarea:not(:disabled), select:not(:disabled), [role="tab"], [role="option"], [role="menuitem"], [role="checkbox"], summary, [tabindex="0"]';

export interface CollectOptions {
  viewport?: { w: number; h: number };
  /** The focused pane / layer element: its targets get the shortest labels. */
  focus?: Element | null;
  max?: number;
}

/**
 * Visible, on-screen clickable elements under `root`, in the order the
 * labels are handed out (SPEC-NAVEGACAO §3.4): the focused pane in
 * reading order (top to bottom, then left to right), then the other
 * panes, then the shell chrome. At most `max` (196); beyond that the
 * ones farthest from the focus are dropped.
 */
export function collectHintTargets(root: ParentNode, o: CollectOptions | { w: number; h: number } = {}): HTMLElement[] {
  const opts: CollectOptions = 'w' in o ? { viewport: o } : o;
  const viewport = opts.viewport ?? { w: window.innerWidth, h: window.innerHeight };
  const max = opts.max ?? HINT_MAX;
  const seen = new Set<HTMLElement>();
  const found: { el: HTMLElement; r: DOMRect; rank: number }[] = [];
  const focus = opts.focus ?? (root instanceof Element ? root.querySelector('[data-leaf].active') : null);
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(HINT_SELECTOR))) {
    if (seen.has(el)) continue;
    // Prefer the outermost target (a row, not its inner spans).
    if (el.parentElement?.closest('[data-hint-target]')) continue;
    // Containers of targets (a focusable listbox) and opted-out chrome
    // (the legend: its keys are already on screen) get no label.
    if (el.querySelector('[data-hint-target]') || el.closest('[data-hint-skip]')) continue;
    if (el.getAttribute('aria-disabled') === 'true') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.bottom < 0 || r.right < 0 || r.top > viewport.h || r.left > viewport.w) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (el.closest('[aria-hidden="true"], [inert]')) continue;
    seen.add(el);
    found.push({ el, r, rank: focus && focus.contains(el) ? 0 : el.closest('[data-leaf]') ? 1 : 2 });
  }
  found.sort((a, b) => a.rank - b.rank || Math.round(a.r.top / 6) - Math.round(b.r.top / 6) || a.r.left - b.r.left);
  if (found.length <= max) return found.map((f) => f.el);
  // Too many: keep the nearest to the focus (or the window's centre).
  const fr = (focus ?? document.activeElement)?.getBoundingClientRect?.();
  const cx = fr && fr.width ? fr.left + fr.width / 2 : viewport.w / 2;
  const cy = fr && fr.height ? fr.top + fr.height / 2 : viewport.h / 2;
  const d = (f: { r: DOMRect }) => (f.r.left + f.r.width / 2 - cx) ** 2 + (f.r.top + f.r.height / 2 - cy) ** 2;
  const keep = new Set([...found].sort((a, b) => d(a) - d(b)).slice(0, max));
  return found.filter((f) => keep.has(f)).map((f) => f.el);
}
