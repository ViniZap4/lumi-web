import { describe, expect, it } from 'vitest';
import { edgeVelocity, pickLane, pickSlot, pickStacked, tiltFor, HYSTERESIS, EDGE_MAX_SPEED, MAX_TILT } from './drag.ts';

describe('pickSlot', () => {
  const mids = [20, 70, 120];
  it('counts the midpoints above the pointer when entering a list', () => {
    expect(pickSlot(mids, 0, null)).toBe(0);
    expect(pickSlot(mids, 21, null)).toBe(1);
    expect(pickSlot(mids, 500, null)).toBe(3);
    expect(pickSlot([], 50, null)).toBe(0);
  });
  it('holds the slot until the midpoint is passed by the hysteresis', () => {
    // Slot 1 (between 20 and 70): moving down to just past 70 does not move it.
    expect(pickSlot(mids, 70 + HYSTERESIS - 1, 1)).toBe(1);
    expect(pickSlot(mids, 70 + HYSTERESIS + 1, 1)).toBe(2);
    // Moving up just past 20 does not move it either.
    expect(pickSlot(mids, 20 - HYSTERESIS + 1, 1)).toBe(1);
    expect(pickSlot(mids, 20 - HYSTERESIS - 1, 1)).toBe(0);
  });
  it('jumps several slots at once on a fast move', () => {
    expect(pickSlot(mids, 400, 0)).toBe(3);
    expect(pickSlot(mids, -50, 3)).toBe(0);
  });
  it('never oscillates on a boundary wiggle', () => {
    let slot = 1;
    const seen = new Set<number>();
    for (let i = 0; i < 50; i++) {
      slot = pickSlot(mids, 70 + Math.sin(i) * (HYSTERESIS - 1), slot);
      seen.add(slot);
    }
    expect([...seen]).toEqual([1]);
  });
});

describe('pickLane', () => {
  const spans = [
    { left: 0, right: 100 },
    { left: 110, right: 210 },
    { left: 220, right: 320 },
  ];
  it('picks the lane under x, else the nearest', () => {
    expect(pickLane(spans, 50, null)).toBe(0);
    expect(pickLane(spans, 150, 0)).toBe(1);
    expect(pickLane(spans, 900, null)).toBe(2);
    expect(pickLane(spans, -40, null)).toBe(0);
    expect(pickLane([], 10, null)).toBe(-1);
  });
  it('keeps the current lane in the gutter', () => {
    expect(pickLane(spans, 107, 0)).toBe(0);
    expect(pickLane(spans, 103, 1)).toBe(1);
    // Inside a lane box the lane under the pointer always wins.
    expect(pickLane(spans, 111, 0)).toBe(1);
  });
});

describe('pickStacked', () => {
  const spans = [
    { left: 0, right: 100, top: 0, bottom: 400 },
    { left: 110, right: 210, top: 0, bottom: 90 },
    { left: 110, right: 210, top: 110, bottom: 200 },
  ];
  it('picks by y among the lanes over each other', () => {
    expect(pickStacked(spans, 1, 40)).toBe(1);
    expect(pickStacked(spans, 1, 150)).toBe(2);
    expect(pickStacked(spans, 2, 40)).toBe(1);
    expect(pickStacked(spans, 1, 900)).toBe(2);
    expect(pickStacked(spans, 1, 106)).toBe(2);
  });
  it('leaves a lane that stands alone, and no lane at all', () => {
    expect(pickStacked(spans, 0, 900)).toBe(0);
    expect(pickStacked([], -1, 10)).toBe(-1);
  });
});

describe('edgeVelocity', () => {
  it('is zero away from the edges and grows towards them', () => {
    expect(edgeVelocity(500, 0, 1000)).toBe(0);
    const a = edgeVelocity(990, 0, 1000);
    const b = edgeVelocity(960, 0, 1000);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(0);
    expect(edgeVelocity(1200, 0, 1000)).toBe(EDGE_MAX_SPEED);
    expect(edgeVelocity(5, 0, 1000)).toBeLessThan(0);
    expect(edgeVelocity(-10, 0, 1000)).toBe(-EDGE_MAX_SPEED);
  });
  it('shrinks the zone on small scrollers', () => {
    expect(edgeVelocity(50, 0, 100)).toBe(0);
    expect(edgeVelocity(80, 0, 100)).toBeGreaterThan(0);
  });
});

describe('tiltFor', () => {
  it('leans with the velocity and is capped', () => {
    expect(tiltFor(0)).toBe(0);
    expect(tiltFor(0.5)).toBeGreaterThan(0);
    expect(tiltFor(-0.5)).toBeLessThan(0);
    expect(tiltFor(50)).toBe(MAX_TILT);
    expect(tiltFor(-50)).toBe(-MAX_TILT);
  });
});

import { flowDrop, flowVerdict, DROP_ASK_MS } from './drag.ts';
import { flowLayout, flowOutcome, type FlowLayout } from './flow-view.ts';

describe('flow board drags (SPEC-QUADRO-VIVO §4.1)', () => {
  const lanes = [{ title: 'A fazer' }, { title: 'Fazendo' }, { title: 'Revisão' }, { title: 'Feito', complete: true }];
  const layout = (policy: string) =>
    flowLayout({ steps: [['A fazer'], ['Fazendo'], ['Revisão'], ['Feito']], to: { 'A fazer': ['Fazendo'], Fazendo: ['Revisão'], Revisão: ['Feito', 'Fazendo'] }, policy }, lanes) as FlowLayout;

  it('verdicts follow the keys: in flow, off flow, refused', () => {
    expect(flowVerdict(flowOutcome(layout('free'), 'A fazer', 'Fazendo'))).toBe('in');
    expect(flowVerdict(flowOutcome(layout('free'), 'A fazer', 'Feito'))).toBe('off');
    expect(flowVerdict(flowOutcome(layout('confirm'), 'A fazer', 'Feito'))).toBe('off');
    expect(flowVerdict(flowOutcome(layout('block'), 'A fazer', 'Feito'))).toBe('block');
    expect(flowVerdict(flowOutcome(layout('block'), 'Revisão', 'Fazendo'))).toBe('in');
  });

  it('block refuses the drop (the card goes home)', () => {
    const r = flowDrop(flowOutcome(layout('block'), 'A fazer', 'Feito'), null, 'k', 3, 0);
    expect(r).toEqual({ act: 'refuse', offFlow: true, ask: null });
  });

  it('free moves an off-flow drop with a notice; an in-flow one quietly', () => {
    expect(flowDrop(flowOutcome(layout('free'), 'A fazer', 'Feito'), null, 'k', 3, 0)).toEqual({ act: 'move', offFlow: true, ask: null });
    expect(flowDrop(flowOutcome(layout('block'), 'A fazer', 'Fazendo'), null, 'k', 1, 0)).toEqual({ act: 'move', offFlow: false, ask: null });
  });

  it('confirm asks, and the same drop again in time moves', () => {
    const o = flowOutcome(layout('confirm'), 'A fazer', 'Feito');
    const first = flowDrop(o, null, 'k', 3, 1000);
    expect(first.act).toBe('ask');
    expect(flowDrop(o, first.ask, 'k', 3, 1000 + DROP_ASK_MS - 1).act).toBe('move');
    expect(flowDrop(o, first.ask, 'k', 3, 1000 + DROP_ASK_MS).act).toBe('ask');
    expect(flowDrop(o, first.ask, 'other', 3, 1100).act).toBe('ask');
    expect(flowDrop(o, first.ask, 'k', 2, 1100).act).toBe('ask');
  });
});
