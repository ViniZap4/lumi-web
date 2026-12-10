// Opens the recurrence rule editor (docs/SPEC-QUADRO-VIVO.md §9.3) over the
// page and resolves with what to write: `{recurrence}` (null clears the
// rule) plus `due` when the editor moves or sets the due date; null when
// cancelled. The component is a lazy chunk; callers write the result with
// `date.set` (recurrence, then due in the same request).

import { mount, unmount } from 'svelte';

export interface RecurrenceResult {
  recurrence: string | null;
  due?: string;
}

export async function openRecurrenceEditor(o: { current: string | null; due: string | null; today: string; anchor?: HTMLElement | DOMRect | null }): Promise<RecurrenceResult | null> {
  const { default: RecurrenceEditor } = await import('./RecurrenceEditor.svelte');
  const prev = document.activeElement as HTMLElement | null;
  const anchor = o.anchor instanceof HTMLElement ? o.anchor.getBoundingClientRect() : (o.anchor ?? null);
  const host = document.createElement('div');
  host.className = 'lumi-recurrence-host';
  document.body.append(host);
  return new Promise((resolve) => {
    let done = false;
    const app = mount(RecurrenceEditor, {
      target: host,
      props: {
        current: o.current,
        due: o.due,
        today: o.today,
        anchor,
        ondone: (r: RecurrenceResult | null) => {
          if (done) return;
          done = true;
          queueMicrotask(() => {
            void unmount(app);
            host.remove();
            prev?.focus?.({ preventScroll: true });
          });
          resolve(r);
        },
      },
    });
  });
}
