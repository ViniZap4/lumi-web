// Overdue task dates (docs/SPEC-QUADRO-VIVO.md §7, SPEC-DATES §3.2): a
// task is overdue when it is open (not DONE, CANCELLED or NON_TASK) and
// its first due token (📅) is before today. Today is the device's date for
// display; ONE timer at the next local midnight (and a check on wake /
// foreground) tells the surfaces to recompute — no polling, 0 frames at
// rest. Shared by Reading, the split preview and Live Preview.

/** The device's local date, YYYY-MM-DD. */
export function localDay(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The first due date (`📅 YYYY-MM-DD`) of a task line, or null. */
export function dueOf(line: string): { date: string; from: number; to: number } | null {
  const m = /📅️?\s*(\d{4}-\d{2}-\d{2})/u.exec(line);
  return m ? { date: m[1], from: m.index, to: m.index + m[0].length } : null;
}

export function isOverdue(due: string, today: string = localDay()): boolean {
  return due < today;
}

const listeners = new Set<(today: string) => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let shown = '';

function fire(): void {
  const d = localDay();
  if (d === shown) return arm();
  shown = d;
  for (const l of [...listeners]) l(d);
  arm();
}

function arm(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!listeners.size) return;
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  timer = setTimeout(fire, Math.max(1000, next.getTime() - now.getTime()));
}

let wakeBound = false;
function bindWake(): void {
  if (wakeBound || typeof document === 'undefined') return;
  wakeBound = true;
  // A laptop asleep past midnight: timers drift, so check on foreground.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && listeners.size) fire();
  });
}

/** Runs `fn` when the local date changes; returns the unsubscribe. */
export function onDayChange(fn: (today: string) => void): () => void {
  if (!shown) shown = localDay();
  listeners.add(fn);
  bindWake();
  if (!timer) arm();
  return () => {
    listeners.delete(fn);
    if (!listeners.size && timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

/** Marks the rendered due chips (`.md-due[data-due]`) under `root`. */
export function markOverdue(root: ParentNode, today: string = localDay()): void {
  root.querySelectorAll<HTMLElement>('.md-due[data-due]').forEach((el) => {
    el.classList.toggle('md-overdue', isOverdue(el.dataset.due ?? '', today));
  });
}

let docWatch: (() => void) | null = null;
/** Keeps every rendered due chip in the document current across midnight
 *  (one subscription for all reader / preview surfaces). */
export function watchDocumentOverdue(): void {
  if (docWatch || typeof document === 'undefined') return;
  docWatch = onDayChange((d) => markOverdue(document, d));
}
