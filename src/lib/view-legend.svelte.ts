// The legend line of an app-like view that has the keyboard (a project
// tab, the calendar, the agenda): the view publishes its keys while it
// holds focus and the shell's legend shows them (projects v2 §3: "the
// legend line shows the tab's keys"). `?` in those views shows the same
// list as a help card.

import { untrack } from 'svelte';
import type { LegendItem } from './legend.ts';
import type { PaletteCommand } from './palette.ts';

export interface ViewLegend {
  /** Mode chip at the start of the line (`projeto`, `calendário`). */
  mode: string;
  items: LegendItem[];
  /** `:` commands of the view (true = handled). Kept for the view that
   *  had the keyboard last: the command line takes focus first. */
  ex?: (line: string) => boolean;
  /** Palette (and leader) entries of the view, kept like `ex`. */
  commands?: PaletteCommand[];
}

class ViewLegendState {
  current = $state.raw<(ViewLegend & { owner: object }) | null>(null);
  private last: { owner: object; ex: (line: string) => boolean } | null = null;
  /** The commands of the view that had the keyboard last. */
  commands = $state.raw<{ owner: object; list: PaletteCommand[] } | null>(null);

  set(owner: object, l: ViewLegend): void {
    this.current = { ...l, owner };
    this.last = l.ex ? { owner, ex: l.ex } : null;
    if (this.commands?.list !== l.commands) this.commands = l.commands ? { owner, list: l.commands } : null;
  }

  /** Run a `:` line in the last focused view; false = not its command. */
  runEx(line: string): boolean {
    return this.last?.ex(line) ?? false;
  }

  /** The view unmounted: its commands go too. */
  drop(owner: object): void {
    if (this.last?.owner === owner) this.last = null;
    if (this.commands?.owner === owner) this.commands = null;
    this.clear(owner);
  }

  clear(owner: object): void {
    queueMicrotask(() => {
      if (this.current?.owner === owner) this.current = null;
    });
  }
}

export const viewLegend = new ViewLegendState();

/** Nested views (a sheet inside a panel): the innermost one that took the
 *  focus publishes; its ancestors see the same focusin and skip it. */
const taken = new WeakSet<Event>();

/** Svelte action: publish `l` while `node` holds focus. */
export function legendWhileFocused(node: HTMLElement, l: ViewLegend): { update(l: ViewLegend): void; destroy(): void } {
  const owner = {};
  let cur = l;
  const on = (e?: Event) => {
    if (e) {
      if (taken.has(e)) return;
      taken.add(e);
    }
    untrack(() => viewLegend.set(owner, cur));
  };
  const off = (e: FocusEvent) => {
    if (!node.contains(e.relatedTarget as Node | null)) viewLegend.clear(owner);
  };
  node.addEventListener('focusin', on);
  node.addEventListener('focusout', off);
  if (node.contains(document.activeElement)) on();
  return {
    update(n) {
      cur = n;
      // Runs inside the template effect: never subscribe it to `current`.
      untrack(() => {
        if (viewLegend.current?.owner === owner) on();
      });
    },
    destroy() {
      node.removeEventListener('focusin', on);
      node.removeEventListener('focusout', off);
      viewLegend.drop(owner);
    },
  };
}
