// The reader's last focused task marker, so a palette / leader command
// (`Space t r`) acts on it after the palette took the focus. Tiny on
// purpose: MarkdownView records it, templates-actions reads it.

let last: WeakRef<HTMLElement> | null = null;

export function noteMarkerFocus(el: HTMLElement): void {
  last = new WeakRef(el);
}

/** The focused marker, else the last focused one still on screen. */
export function focusedMarker(): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null;
  if (a?.matches?.('input[data-task], span.md-task[data-task]')) return a;
  const el = last?.deref() ?? null;
  return el && el.isConnected ? el : null;
}
