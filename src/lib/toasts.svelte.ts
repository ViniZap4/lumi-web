// Toast stack (SPEC-PARTE2 §1, "toasts sliding and stacking"): short
// status messages that slide in from the bottom and stack, newest at
// the bottom, at most MAX_TOASTS (the oldest leaves first). Each one
// dismisses itself; a repeat of the visible newest text just renews it.

import type { DateIconKind } from './date-icons.ts';

export type ToastTone = 'info' | 'warn' | 'error';

/** A button on the toast (e.g. "Desfazer" after a headless write). */
export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
  action?: ToastAction;
  /** More buttons (a reminder: Concluir / Adiar 10 min / 1 h / Amanhã). */
  actions?: ToastAction[];
  /** A dates icon in place of the tone dot (a reminder: `bell`). */
  icon?: DateIconKind;
}

export const MAX_TOASTS = 3;

/** Default lifetime per tone (ms). */
export const TOAST_MS: Record<ToastTone, number> = { info: 3500, warn: 4500, error: 6000 };

/** With an undo button: longer than a plain one. */
export const UNDO_TOAST_MS = 8000;

class Toasts {
  list = $state<Toast[]>([]);
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  private seq = 1;

  push(text: string, tone: ToastTone = 'info', ms: number = TOAST_MS[tone], action?: ToastAction | ToastAction[], icon?: DateIconKind): number {
    const last = this.list[this.list.length - 1];
    if (!action && last && !last.action && !last.actions && last.text === text && last.tone === tone) {
      this.arm(last.id, ms);
      return last.id;
    }
    const t: Toast = Array.isArray(action)
      ? { id: this.seq++, text, tone, actions: action }
      : action
        ? { id: this.seq++, text, tone, action }
        : { id: this.seq++, text, tone };
    if (icon) t.icon = icon;
    let next = [...this.list, t];
    while (next.length > MAX_TOASTS) {
      this.clearTimer(next[0].id);
      next = next.slice(1);
    }
    this.list = next;
    this.arm(t.id, ms);
    return t.id;
  }

  dismiss(id: number): void {
    this.clearTimer(id);
    this.list = this.list.filter((t) => t.id !== id);
  }

  clear(): void {
    for (const id of this.timers.keys()) this.clearTimer(id);
    this.list = [];
  }

  private arm(id: number, ms: number): void {
    this.clearTimer(id);
    if (ms > 0) this.timers.set(id, setTimeout(() => this.dismiss(id), ms));
  }

  private clearTimer(id: number): void {
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
  }
}

export const toasts = new Toasts();
