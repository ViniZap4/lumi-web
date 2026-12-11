// Hover card lifecycle conformance (SPEC-PARTE2 §4.1, LUMI-179) over the
// shared vectors in lumi-spec `vectors/hover/lifecycle.cases.json` (the
// spec/ submodule, or the umbrella's spec/ when this repo sits inside
// it). Each case replays its events on a HoverIntent with a fake clock
// and checks the one visible card and the controller state.
//
// CI checks out web-client alone, without spec/: the suite then skips.

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { HoverIntent, HOVER_DELAY_MS, HOVER_HIDE_MS, HOVER_HANDOFF_MS, HOVER_SCROLL_PX } from './hover-preview.ts';

interface Ev {
  ev: string;
  link?: string;
  ms?: number;
  key?: string;
  target?: string;
  dy?: number;
  name?: string;
}
interface Case {
  id: string;
  events: Ev[];
  expect: { card: string | null; state: string };
  clients?: string[];
}
type Doc = { timing: { delay_ms: number; grace_ms: number; handoff_ms: number; scroll_threshold_px: number }; cases: Case[] };

const a = import.meta.glob('/spec/vectors/hover/lifecycle.cases.json', { eager: true, import: 'default' }) as Record<string, Doc>;
const b = import.meta.glob('../../../spec/vectors/hover/lifecycle.cases.json', { eager: true, import: 'default' }) as Record<string, Doc>;
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as Doc | undefined;
const cases = (doc?.cases ?? []).filter((c) => !c.clients || c.clients.includes('web'));

/** Replays a case; the card is the controller's one value. */
function replay(c: Case): { card: string | null; state: string } {
  let card: string | null = null;
  const h = new HoverIntent<string>((t) => (card = t), () => (card = null));
  for (const e of c.events) {
    switch (e.ev) {
      case 'enter': h.enter(e.link!, e.link!); break;
      case 'leave': h.leave(e.link); break;
      case 'enter_card': h.enterCard(); break;
      case 'leave_card': h.leaveCard(); break;
      case 'wait': vi.advanceTimersByTime(e.ms ?? 0); break;
      case 'key': {
        if (e.key === 'K' && e.link) {
          h.showNow(e.link, e.link);
          break;
        }
        const r = h.key(e.key ?? '');
        // Activation closes first, then routes (§4.1 rule 1).
        if (r.act === 'open' || r.act === 'vsplit' || r.act === 'hsplit') h.close();
        break;
      }
      case 'click':
        if (e.target === 'card') break;
        if (e.target === 'card_open') h.close();
        else h.pointerDown(false);
        break;
      case 'scroll': h.scrolled(e.dy ?? 0, e.target === 'card'); break;
      case 'navigate':
      case 'blur':
      case 'detach':
      case 'layer':
        h.close();
        break;
      default: throw new Error(`unknown event ${e.ev}`);
    }
  }
  return { card, state: h.phase };
}

describe.skipIf(!doc)('hover card lifecycle vectors (web)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('pins the same timing', () => {
    expect(doc!.timing).toEqual({ delay_ms: HOVER_DELAY_MS, grace_ms: HOVER_HIDE_MS, handoff_ms: HOVER_HANDOFF_MS, scroll_threshold_px: HOVER_SCROLL_PX });
    expect(cases.length).toBeGreaterThan(20);
  });
  for (const c of cases) {
    it(c.id, () => {
      expect(replay(c)).toEqual(c.expect);
    });
  }
});
