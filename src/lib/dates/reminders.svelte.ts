// Reminders on the web (CONTRACT §4, SPEC-DATES §2): while a tab is open,
// the open book's reminders of the next 24 h (from `agenda.read`) are
// scheduled as timers and re-planned when the feed changes the notes.
// When one comes due: an in-app toast with Concluir / Adiar 10 min /
// Adiar 1 h / Amanhã (each an op), plus a system notification when the
// user allowed them (asked only when a reminder is first set). No server
// push in this wave. "Lembretes" in Settings turns it all off.
// Lazy chunk, started when the shell is idle.

import { toasts } from '../toasts.svelte.ts';
import { readAgenda, setRemind, toggleItem, type AgendaItem } from './agenda.svelte.ts';
import { addDays, localStamp, remindAt, todayLocal } from './when.ts';
import t from '../i18n/catalog/dates.ts';

/** Max ms ahead a timer is armed (re-planned well before). */
export const HORIZON_MS = 24 * 3600_000;
/** A reminder missed by up to this much (tab asleep) still fires. */
export const GRACE_MS = 10 * 60_000;
/** Re-plan period (catches midnight, sleeping tabs). */
const REPLAN_MS = 30 * 60_000;
const FIRED_KEY = 'lumi.reminders.fired';

export interface Due {
  key: string;
  at: number;
  item: AgendaItem;
}

/** The identity of one reminder firing (item + reminder value). */
export function reminderKey(vaultID: string, it: AgendaItem): string {
  return `${vaultID}|${it.note_id ?? it.note}|${it.kind}|${it.title}|${it.remind}`;
}

/** Undone items with a reminder due in (now − grace, now + horizon]. */
export function dueReminders(vaultID: string, items: readonly AgendaItem[], now: number): Due[] {
  const out: Due[] = [];
  for (const it of items) {
    if (!it.remind || it.done) continue;
    const at = remindAt(it.remind);
    if (at <= now - GRACE_MS || at > now + HORIZON_MS) continue;
    out.push({ key: reminderKey(vaultID, it), at, item: it });
  }
  return out.sort((a, b) => a.at - b.at);
}

function loadFired(): Set<string> {
  try {
    const raw = localStorage.getItem(FIRED_KEY);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr.slice(-500) : []);
  } catch {
    return new Set();
  }
}

function saveFired(s: Set<string>): void {
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify([...s].slice(-500)));
  } catch {
    /* private mode: at worst a reminder shows twice */
  }
}

export class Reminders {
  private vaultID: string | null = null;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private replanTimer: ReturnType<typeof setInterval> | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private fired = loadFired();
  private seq = 0;
  /** Last plan (tests, the settings hint). */
  planned = $state(0);

  /** Starts (or switches) scheduling for a book; null stops. */
  attach(vaultID: string | null): void {
    if (vaultID === this.vaultID) return;
    this.stop();
    this.vaultID = vaultID;
    if (!vaultID) return;
    void this.plan();
    this.replanTimer = setInterval(() => void this.plan(), REPLAN_MS);
  }

  /** The feed changed notes: re-plan soon. */
  changed(): void {
    if (!this.vaultID) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.plan(), 1500);
  }

  stop(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    if (this.replanTimer) clearInterval(this.replanTimer);
    if (this.debounce) clearTimeout(this.debounce);
    this.replanTimer = null;
    this.debounce = null;
    this.vaultID = null;
    this.planned = 0;
  }

  /** Those books are gone: the reminders shown name their notes. */
  forget(gone: (vault: string) => boolean): void {
    this.fired = new Set([...this.fired, ...loadFired()].filter((k) => !gone(k.split('|')[0])));
    saveFired(this.fired);
    if (this.vaultID && gone(this.vaultID)) this.stop();
  }

  async plan(): Promise<void> {
    const vid = this.vaultID;
    if (!vid) return;
    const seq = ++this.seq;
    const today = todayLocal();
    let items: AgendaItem[];
    try {
      const r = await readAgenda(vid, { from: addDays(today, -1), to: addDays(today, 1), overdue: false, done: false });
      items = r.items ?? [];
    } catch {
      return; // offline / old server: keep the current timers
    }
    if (seq !== this.seq || vid !== this.vaultID) return;
    this.schedule(vid, items, Date.now());
  }

  /** Arms one timer per due reminder (exported for tests). */
  schedule(vid: string, items: readonly AgendaItem[], now: number): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    const due = dueReminders(vid, items, now).filter((d) => !this.fired.has(d.key));
    for (const d of due) this.timers.set(d.key, setTimeout(() => this.fire(vid, d), Math.max(0, d.at - Date.now())));
    this.planned = due.length;
  }

  private fire(vid: string, d: Due): void {
    this.timers.delete(d.key);
    if (vid !== this.vaultID || this.fired.has(d.key)) return;
    this.fired.add(d.key);
    saveFired(this.fired);
    const it = d.item;
    const when = it.remind && it.remind.length >= 16 ? it.remind.slice(11) : '';
    const text = `${it.title || t.reminder.fallback}${when ? ' · ' + when : ''}`;
    const snooze = (ms: number) => () => void this.snooze(vid, it, localStamp(Date.now() + ms));
    const actions = [
      ...(it.kind === 'task' || it.kind === 'card' ? [{ label: t.reminder.complete, run: () => void this.done(vid, it) }] : []),
      { label: t.reminder.snooze10, run: snooze(10 * 60_000) },
      { label: t.reminder.snooze1h, run: snooze(3600_000) },
      { label: t.reminder.tomorrow, run: () => void this.snooze(vid, it, `${addDays(todayLocal(), 1)} ${when || '09:00'}`) },
    ];
    toasts.push(text, 'info', 0, actions, 'bell');
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
        const n = new Notification(it.title || t.reminder.fallback, { body: `${when ? when + ' · ' : ''}${it.note.replace(/\.(md|canvas)$/, '')}`, tag: d.key, silent: false });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      }
    } catch {
      /* notifications blocked: the toast stays */
    }
  }

  private async done(vid: string, it: AgendaItem): Promise<void> {
    const r = await toggleItem(vid, { ...it, done: false });
    if (!r.ok) toasts.push(r.error, 'warn');
    this.changed();
  }

  private async snooze(vid: string, it: AgendaItem, remind: string): Promise<void> {
    const r = await setRemind(vid, it, remind);
    if (!r.ok) toasts.push(r.error, 'warn');
    this.changed();
  }
}

export const reminders = new Reminders();
