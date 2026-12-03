import { describe, expect, it, vi, afterEach } from 'vitest';
import { dueReminders, reminderKey, Reminders } from './reminders.svelte.ts';
import { toasts } from '../toasts.svelte.ts';
import type { AgendaItem } from '../ops/dates-ops.ts';

const item = (p: Partial<AgendaItem>): AgendaItem => ({ kind: 'task', note: 'A.md', note_id: 'n1', order: 0, title: 'Ligar', done: false, ...p });

describe('reminders', () => {
  afterEach(() => {
    vi.useRealTimers();
    toasts.clear();
  });
  it('picks undone reminders in the next 24 h (and just missed ones)', () => {
    const now = new Date(2026, 11, 2, 10, 0).getTime();
    const items = [
      item({ title: 'a', remind: '2026-12-02 10:30' }),
      item({ title: 'b', remind: '2026-12-02 09:55' }), // 5 min late: still fires
      item({ title: 'c', remind: '2026-12-02 08:00' }), // too old
      item({ title: 'd', remind: '2026-12-04 10:00' }), // beyond 24 h
      item({ title: 'e', remind: '2026-12-02 11:00', done: true }),
      item({ title: 'f', remind: '2026-12-03' }), // 09:00 tomorrow
    ];
    expect(dueReminders('v', items, now).map((d) => d.item.title)).toEqual(['b', 'a', 'f']);
  });
  it('fires a toast with Concluir / Adiar / Amanhã once', () => {
    vi.useFakeTimers();
    const now = new Date(2026, 11, 2, 10, 0);
    vi.setSystemTime(now);
    const r = new Reminders();
    (r as unknown as { vaultID: string }).vaultID = 'v';
    const it = item({ remind: '2026-12-02 10:01' });
    r.schedule('v', [it], now.getTime());
    expect(r.planned).toBe(1);
    vi.advanceTimersByTime(61_000);
    const t = toasts.list.at(-1)!;
    expect(t.text).toContain('Ligar');
    expect(t.actions?.map((a) => a.label)).toEqual(['Concluir', 'Adiar 10 min', 'Adiar 1 h', 'Amanhã']);
    // re-planning the same reminder does not fire it again
    r.schedule('v', [it], Date.now());
    expect(r.planned).toBe(0);
    expect(reminderKey('v', it)).toContain('Ligar');
  });
});
