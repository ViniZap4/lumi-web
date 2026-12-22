// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { CompletionContext, type Completion } from '@codemirror/autocomplete';
import { lumiMarkdown } from '../markdown-lang.ts';
import { inputAt, runSuggest, applyItem, langInfos, forgetIndex, type SuggestDeps } from './source.ts';
import type { NoteSummary } from '../types.ts';
import { parsedState } from '../../test/parsed-state.ts';

const ext = [lumiMarkdown([])];
function stateOf(doc: string, pos = doc.length) {
  const s = parsedState({ doc, selection: { anchor: pos }, extensions: ext });
  return s;
}

describe('inputAt (editor context)', () => {
  it('fenced code: the opening line is not code, inner lines are, the closing line is marked', () => {
    const doc = '```py\nx = 1\n```';
    expect(inputAt(stateOf(doc, 5), 5, false)).toMatchObject({ before: '```py', inCode: false, closingFence: false });
    expect(inputAt(stateOf(doc, 9), 9, false).inCode).toBe(true);
    expect(inputAt(stateOf(doc), doc.length, false)).toMatchObject({ inCode: true, closingFence: true });
  });
  it('inline code is code; prose is not', () => {
    expect(inputAt(stateOf('a `#ta'), 6, false).inCode).toBe(false); // unclosed backtick = text
    expect(inputAt(stateOf('a `#ta` b', 6), 6, false).inCode).toBe(true);
  });
  it('frontmatter: lines above the cursor, null after the closing ---', () => {
    const doc = '---\ntitle: x\nta\n---\nbody';
    expect(inputAt(stateOf(doc, 15), 15, false).fmAbove).toEqual(['title: x']);
    expect(inputAt(stateOf(doc), doc.length, false).fmAbove).toBeNull();
  });
});

describe('langInfos', () => {
  it('uses a valid lowercase token: the name, else an alias', () => {
    expect(langInfos([{ name: 'C++', alias: ['cpp'] }, { name: 'Common Lisp', alias: ['lisp'] }, { name: 'Bad Name', alias: [] }]).map((l) => l.token)).toEqual(['c++', 'lisp']);
  });
});

const note = (id: string, path: string, title: string): NoteSummary => ({ id, vault_id: 'v', path, title, created_at: '', updated_at: '1' });
function deps(fetched: string[] = []): SuggestDeps {
  return {
    vaultID: () => 'v1',
    notes: () => [note('self', 'me.md', 'Me'), note('road', 'roadmap.md', 'Roadmap')],
    selfID: () => 'self',
    notePath: () => 'me.md',
    languages: () => [{ name: 'Python', alias: ['py'] }],
    fetch: async (_v, id) => {
      fetched.push(id);
      return { body: '# Goals\n## Risks\n#plan', frontmatter: {} };
    },
  };
}

describe('runSuggest', () => {
  it('[[note# fetches the target once and lists its headings', async () => {
    forgetIndex();
    const fetched: string[] = [];
    const s = stateOf('see [[Roadmap#ri');
    const r = await runSuggest(new CompletionContext(s, s.doc.length, false), deps(fetched));
    expect(r!.options.map((o) => o.label)).toEqual(['Risks']);
    expect(fetched).toContain('road');
  });
  it('plain prose loads nothing', async () => {
    const s = stateOf('just text');
    expect(await runSuggest(new CompletionContext(s, s.doc.length, false), deps())).toBeNull();
  });
  it('code fences list languages', async () => {
    const s = stateOf('```py');
    const r = await runSuggest(new CompletionContext(s, s.doc.length, false), deps());
    expect(r!.options.map((o) => o.label)).toEqual(['python']);
  });
});

describe('accepting', () => {
  it('is ONE transaction with a minimal ranged change, cursor after the insert', async () => {
    forgetIndex();
    const doc = '> [!ti] title';
    const view = new EditorView({ state: EditorState.create({ doc, selection: { anchor: 6 }, extensions: ext }), parent: document.body });
    const r = (await runSuggest(new CompletionContext(view.state, 6, false), deps()))!;
    const tip = r.options.find((o) => o.label === 'Dica') as Completion;
    const trs: { changes: string[] }[] = [];
    const orig = view.dispatch.bind(view);
    view.dispatch = ((...a: Parameters<typeof orig>) => {
      const spec = a[0] as { changes?: { from: number; to: number; insert: string } };
      trs.push({ changes: spec.changes ? [JSON.stringify(spec.changes)] : [] });
      return orig(...a);
    }) as typeof view.dispatch;
    (tip.apply as (v: EditorView, c: Completion, f: number, t: number) => void)(view, tip, r.from, r.to!);
    expect(view.state.doc.toString()).toBe('> [!tip] title');
    expect(trs).toHaveLength(1);
    expect(trs[0].changes).toEqual([JSON.stringify({ from: 6, to: 6, insert: 'p' })]);
    expect(view.state.selection.main.head).toBe(8);
    view.destroy();
  });
  it('a multi-line snippet is ONE minimal change, the caret lands on $0', async () => {
    forgetIndex();
    const doc = 'x\n> /code';
    const view = new EditorView({ state: EditorState.create({ doc, selection: { anchor: doc.length }, extensions: ext }), parent: document.body });
    const r = (await runSuggest(new CompletionContext(view.state, doc.length, false), deps()))!;
    const code = r.options.find((o) => o.label === 'Bloco de código') as Completion;
    let n = 0;
    const orig = view.dispatch.bind(view);
    view.dispatch = ((...a: Parameters<typeof orig>) => {
      n++;
      return orig(...a);
    }) as typeof view.dispatch;
    (code.apply as (v: EditorView, c: Completion, f: number, t: number) => void)(view, code, r.from, r.to!);
    expect(view.state.doc.toString()).toBe('x\n> ```\n>\n> ```');
    expect(n).toBe(1);
    expect(view.state.selection.main.head).toBe('x\n> ```'.length);
    view.destroy();
  });
  it('words come from the open note once the idle scan built the table', async () => {
    forgetIndex();
    const doc = 'planejamento e planejamento\nplane';
    const s = stateOf(doc);
    const first = await runSuggest(new CompletionContext(s, doc.length, false), deps());
    expect(first).toBeNull(); // nothing indexed yet: the scan runs at idle
    await new Promise((r) => setTimeout(r, 120));
    const r = await runSuggest(new CompletionContext(s, doc.length, false), deps());
    expect(r!.options.map((o) => [o.label, o.detail, o.type])).toEqual([['planejamento', '2×', 'word']]);
    const off = await runSuggest(new CompletionContext(s, doc.length, false), { ...deps(), providers: () => ({ words: false, snippets: true, closers: true }) });
    expect(off).toBeNull();
  });
  it('applyItem with nothing to change only moves the cursor', () => {
    const view = new EditorView({ state: EditorState.create({ doc: '#tag' }), parent: document.body });
    applyItem(view, { label: '#tag', kind: 'tag', insert: 'tag' }, 1, 4);
    expect(view.state.doc.toString()).toBe('#tag');
    view.destroy();
  });
});

describe('index lifetime', () => {
  it('scheduleForget drops the index after a while unless a query comes back', async () => {
    const { vi } = await import('vitest');
    const m = await import('./source.ts');
    vi.useFakeTimers();
    try {
      const fetched: string[] = [];
      const s = stateOf('[[Roadmap#');
      await m.runSuggest(new CompletionContext(s, s.doc.length, false), deps(fetched));
      expect(fetched).toEqual(['road']);
      m.scheduleForget();
      vi.advanceTimersByTime(m.FORGET_AFTER_MS + 1);
      await m.runSuggest(new CompletionContext(s, s.doc.length, false), deps(fetched));
      expect(fetched).toEqual(['road', 'road']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('LUMI-337: files in the `![[` list', () => {
  const pick = async (over: Partial<SuggestDeps>, doc = 'ver ![[fot') => {
    forgetIndex();
    const s = stateOf(doc);
    const view = new EditorView({ state: s });
    const r = await runSuggest(new CompletionContext(s, doc.length, false), { ...deps(), notePath: () => 'P/me.md', notes: () => [note('self', 'P/me.md', 'Me')], ...over });
    const c = r?.options.find((o) => o.type === 'media');
    if (!c) return null;
    (c.apply as (v: EditorView, c: Completion, a: number, b: number) => void)(view, c, r!.from, r!.to ?? doc.length);
    return view.state.doc.toString();
  };
  it("come from the book's own list, with their real path", async () => {
    expect(await pick({ files: async () => ['attachments/fot#1.png'] })).toBe('ver ![fot#1.png](../attachments/fot%231.png)');
    expect(await pick({ files: async () => ['n.csv', 'attachments/foto 2.png'] })).toBe('ver ![foto 2.png](<../attachments/foto 2.png>)');
  });
  it('picked inside an embed already there, nothing of the old one stays', async () => {
    const files = async () => ['attachments/foto 2.png'];
    forgetIndex();
    const doc = 'a ![[fotover.png]] b';
    const s = stateOf(doc, 'a ![[fot'.length);
    const view = new EditorView({ state: s });
    const r = (await runSuggest(new CompletionContext(s, 'a ![[fot'.length, false), { ...deps(), files }))!;
    const c = r.options.find((o) => o.type === 'media')!;
    (c.apply as (v: EditorView, c: Completion, a: number, b: number) => void)(view, c, r.from, r.to!);
    expect(view.state.doc.toString()).toBe('a ![foto 2.png](<attachments/foto 2.png>) b');
  });
  it('the list does not come: the ones the notes name by path, never a bare name (its folder is not known)', async () => {
    forgetIndex();
    const state = stateOf('![[fot-solta.png]] ![[/img/fot.png]]\n\nver ![[fot');
    const files = () => new Promise<string[]>(() => {});
    const run = () => runSuggest(new CompletionContext(state, state.doc.length, false), { ...deps(), notes: () => [note('self', 'me.md', 'Me')], files });
    await vi.waitFor(async () => {
      const r = await run();
      expect(r?.options.filter((o) => o.type === 'media').map((o) => o.label)).toEqual(['fot.png']);
    }, { timeout: 4000 });
  });
});
