// @vitest-environment jsdom
//
// SPEC-NAVEGACAO-PROJETOS conformance (N1): spec/vectors/projnav views.json,
// history.json and jump.json `keys`, plus the shell's `Space P` and the
// `picker` keymap cases. Every suite drives production code: the history
// cases run through the shell's NavHistory with the controller's key and
// project-state update (views/vault/nav.svelte.ts), `Space P` through the
// palette's leader entries and the model routing. Skips cleanly without spec/.

import { describe, expect, it } from 'vitest';
import { byDigit, cursorIn, defaultView, digitOf, fromTab, parseView, stepView } from './views.ts';
import { navKey, setProjectState } from './history.ts';
import type { ProjectPaneState } from './pane-state.ts';
import { NavHistory } from '../../nav/history.ts';
import { gotoKeys } from './goto.ts';
import { projectOpen } from './leader.ts';
import { pickerKey, type PickerState } from './picker-keys.ts';
import { leaderCommand } from '../../palette.ts';
import { paletteCommands } from '../../../views/vault/palette-commands.ts';
import type { Workspace } from '../../../views/vault/workspace.svelte.ts';
import { pnavPending } from '../../../test/pnav-gate.ts';
import type { ViewId } from '../types.ts';

const pick = (a: Record<string, unknown>, b: Record<string, unknown>): unknown => Object.values(a)[0] ?? Object.values(b)[0];

interface Views {
  registry: { digit: number; id: ViewId }[];
  default: { overview: boolean; expect: ViewId }[];
  step: { from: string; by: number; expect: ViewId }[];
  parse: { view: string; display?: string; expect: ViewId | null }[];
  cursor: { name: string; view: ViewId; shared: string; visible: string[]; ancestors?: string[]; expect: string }[];
}
interface ProjOp {
  op: string;
  target?: string;
  view?: string;
  remembered?: string;
  value?: string;
}
interface History {
  cases: { name: string; ops: ProjOp[]; expect: { entries: unknown[]; at: number; panel: boolean; edge?: string } }[];
}
interface Jump {
  keys: { keys: string[]; expect: Record<string, unknown> }[];
}
interface Case {
  id: string;
  context: string;
  keys: string[];
  state?: (PickerState & { projects_model?: 1 | 2 }) | null;
  expect: { command: string | null; args?: Record<string, unknown> };
  clients?: string[];
  change?: string;
  changes_for?: string[];
}

const views = pick(
  import.meta.glob('/spec/vectors/projnav/views.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../../spec/vectors/projnav/views.json', { eager: true, import: 'default' }),
) as Views | undefined;
const history = pick(
  import.meta.glob('/spec/vectors/projnav/history.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../../spec/vectors/projnav/history.json', { eager: true, import: 'default' }),
) as History | undefined;
const jump = pick(
  import.meta.glob('/spec/vectors/projnav/jump.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../../spec/vectors/projnav/jump.json', { eager: true, import: 'default' }),
) as Jump | undefined;
const keymap = pick(
  import.meta.glob('/spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../../spec/vectors/keymap/keymap.cases.json', { eager: true, import: 'default' }),
) as { cases: Case[] } | undefined;

const v = views ?? { registry: [], default: [], step: [], parse: [], cursor: [] };
const h = history ?? { cases: [] };
const j = jump ?? { keys: [] };
const runs = (c: Case): boolean => (!c.clients || c.clients.includes('web')) && !pnavPending(c) && (c.change === 'PNAV' || !(c.changes_for ?? []).includes('web'));
const shellP = (keymap?.cases ?? []).filter((c) => c.context !== 'projects2' && c.keys[0] === '<Space>' && c.keys[1] === 'P' && c.expect.command === 'project.open' && runs(c));
const picker = (keymap?.cases ?? []).filter((c) => c.context === 'picker' && runs(c));

describe.skipIf(!views)('projnav views.json', () => {
  for (const r of v.registry) it(`registry ${r.digit} ${r.id}`, () => {
    expect(byDigit(r.digit)).toBe(r.id);
    expect(digitOf(r.id)).toBe(r.digit);
  });
  for (const c of v.default) it(`default overview=${c.overview}`, () => expect(defaultView(c.overview)).toBe(c.expect));
  for (const c of v.step) it(`step ${c.from} ${c.by}`, () => expect(stepView(c.from, c.by)).toBe(c.expect));
  for (const c of v.parse) it(`parse ${c.view} ${c.display ?? ''}`, () => expect(parseView(c.view, c.display)).toBe(c.expect));
  for (const c of v.cursor) it(`cursor ${c.name}`, () => expect(cursorIn(c.view, c.shared, c.visible, c.ancestors ?? [])).toBe(c.expect));
});

/** The pane as the vectors see it: a NavHistory the controller feeds (one
 *  entry per address, `navKey`), the project view's state reported onto its
 *  entry (`setProjectState`), and the panel, which lives in the view only. */
class Pane {
  h = new NavHistory<{ kind: string; note: string; tab: string | null }>();
  panel = false;
  edge = '';
  private get project(): boolean {
    const k = this.h.current?.data?.kind;
    return k === 'project' || k === 'overview';
  }
  private show(kind: string, note: string, tab: string | null): void {
    const v2 = kind === 'project' || kind === 'overview';
    const key = navKey('v', note, null, tab, v2);
    if (this.h.current?.key !== key) this.panel = false;
    this.h.push({ key, title: note, data: { kind, note, tab } });
  }
  apply(o: ProjOp): void {
    const cur = this.h.current?.data;
    switch (o.op) {
      case 'open_note':
      case 'open_issue':
        return this.show(o.op === 'open_note' ? 'note' : 'issue', o.target!, null);
      case 'open_project': {
        // The same project keeps the shown view unless the key names one
        // (ProjectPaneView2: viewOf(tab) = fromTab(tab) ?? remembered()).
        const same = cur?.kind === 'project' && cur.note === o.target;
        const view = o.view ?? (same ? cur.tab : null) ?? fromTab(o.remembered ?? '') ?? 'board';
        return this.show('project', o.target!, view);
      }
      case 'overview':
        return this.show('overview', o.target!, 'list');
      case 'view':
        if (this.project) this.show(cur!.kind, cur!.note, o.view!);
        return;
      case 'lens':
      case 'filter':
      case 'group':
      case 'cursor':
      case 'cycle':
        if (this.project) setProjectState(this.h, cur!.note, { [o.op]: o.value } as ProjectPaneState);
        return;
      case 'panel_open':
        if (this.project) this.panel = true;
        return;
      case 'back':
      case 'forward': {
        const r = o.op === 'back' ? this.h.back() : this.h.forward();
        this.edge = r.moved ? '' : (r.edge ?? '');
        if (r.moved) this.panel = false;
        return;
      }
    }
  }
  get entries(): Record<string, unknown>[] {
    return this.h.entries.map((e) => {
      const d = e.data!;
      const s = (e.cursor ?? {}) as ProjectPaneState;
      const out: Record<string, unknown> = { kind: d.kind, target: d.note };
      if (d.tab) out.view = d.tab;
      for (const k of ['lens', 'filter', 'group', 'cursor', 'cycle'] as const) if (s[k]) out[k] = s[k];
      return out;
    });
  }
}

describe.skipIf(!history)('projnav history.json (NavHistory + the controller key)', () => {
  for (const c of h.cases) {
    it(c.name, () => {
      const pane = new Pane();
      for (const o of c.ops) pane.apply(o);
      expect(pane.entries).toEqual(c.expect.entries);
      expect(pane.h.index).toBe(c.expect.at);
      expect(pane.panel).toBe(c.expect.panel);
      expect(pane.edge || undefined).toBe(c.expect.edge);
    });
  }
});

describe.skipIf(!jump)('projnav jump.json keys', () => {
  for (const c of j.keys) it(c.keys.join(' '), () => expect(gotoKeys(c.keys)).toEqual(c.expect));
});

describe.skipIf(!keymap)('keymap vectors: Space P from the shell contexts (web)', () => {
  // The palette's leader entries, run against a workspace that records the
  // openProject call; the book's model then routes it (p2open.routeProject).
  let call: [string, Record<string, unknown>] | null = null;
  const any: object = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.iterator || k === 'then' ? undefined : any),
    apply: () => undefined,
  });
  const ws = new Proxy({}, {
    get: (_t, k) =>
      k === 'openProject' ? (view: string, o: Record<string, unknown> = {}) => void (call = [view, o]) : k === 'pane' ? 'note' : k === 'primaryViews' ? [] : any,
  }) as unknown as Workspace;
  const cmds = paletteCommands(ws);
  it('has cases to run', () => expect(shellP.length).toBeGreaterThan(40));
  for (const c of shellP) {
    it(`${c.id}`, () => {
      const cmd = leaderCommand(cmds, 'P' + c.keys.slice(2).join(''));
      expect(cmd).not.toBeNull();
      call = null;
      cmd!.run();
      expect(call).not.toBeNull();
      const [view, o] = call!;
      const got = projectOpen(view, o, c.state?.projects_model === 2 ? 2 : 1);
      if (c.expect.args) expect(got).toEqual(c.expect.args);
    });
  }
});

describe.skipIf(!keymap)('keymap vectors: picker (web)', () => {
  const toKey = (k: string) => {
    const named: Record<string, string> = { '<CR>': 'Enter', '<Esc>': 'Escape', '<BS>': 'Backspace', '<Up>': 'ArrowUp', '<Down>': 'ArrowDown' };
    const m = /^<C-(.)>$/.exec(k);
    return { key: m ? m[1] : (named[k] ?? k), ctrlKey: !!m, metaKey: false, altKey: false };
  };
  it('runs the picker cases as gating', () => expect(picker.length).toBeGreaterThan(10));
  for (const c of picker) {
    it(`${c.id}`, () => {
      let got = null as ReturnType<typeof pickerKey>;
      for (const k of c.keys) got = pickerKey(toKey(k), c.state ?? {});
      expect(got?.command ?? null).toBe(c.expect.command);
      if (c.expect.args) expect(got?.args).toEqual(c.expect.args);
    });
  }
});
