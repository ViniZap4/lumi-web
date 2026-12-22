// @vitest-environment jsdom
//
// Live Preview embeds (LFM 1.1 §3.14): widgets honour size/alignment,
// the toolbar writes only the parameter run as one ranged change, and
// the :imgsize / :imgalign ex commands do the same from the keyboard.

import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { computeLivePreview, livePreview, type LPSpec } from './live-preview.ts';
import { parsedState } from '../test/parsed-state.ts';

function stateAt(doc: string, cursor: number, readOnly = false): EditorState {
  const st = parsedState({
    doc,
    selection: { anchor: cursor },
    extensions: [markdown({ base: markdownLanguage }), EditorState.readOnly.of(readOnly)],
  });
  return st;
}

function widgets(doc: string, cursor: number) {
  return computeLivePreview(stateAt(doc, cursor)).filter((s): s is Extract<LPSpec, { type: 'widget' }> => s.type === 'widget');
}

function mount(doc: string, cursor: number, readOnly = false) {
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [markdown({ base: markdownLanguage }), livePreview(), EditorState.readOnly.of(readOnly)],
    }),
    parent: document.body,
  });
  ensureSyntaxTree(view.state, view.state.doc.length, 5000);
  view.dispatch({ selection: { anchor: cursor } });
  return view;
}

describe('Live Preview: embed specs', () => {
  it('a wiki embed alone on its line is a block embed with params', () => {
    const doc = '![[foto.png|400|center]]\n\nend';
    const [w] = widgets(doc, doc.length);
    expect(w).toMatchObject({ from: 0, to: 24, widget: { kind: 'image', src: 'foto.png', alt: 'foto.png', embed: { media: 'image', block: true, params: { width: { value: 400, unit: 'px' }, align: 'center' } } } });
  });
  it('inline embeds keep the size, drop the alignment', () => {
    const doc = 'veja ![a|200|right](a.png) aqui\n\nend';
    const [w] = widgets(doc, doc.length);
    expect(w.widget).toMatchObject({ kind: 'image', alt: 'a', embed: { block: false, params: { width: { value: 200, unit: 'px' } } } });
    expect((w.widget as { embed: { params: object } }).embed.params).not.toHaveProperty('align');
  });
  it('media kinds by extension; notes as cards', () => {
    const doc = '![[aula.mp4|640x360]]\n\n![[Plano|50%]]\n\n![](som.ogg)\n\nend';
    const ws = widgets(doc, doc.length).map((s) => (s.widget as { embed: { media: string } }).embed.media);
    expect(ws).toEqual(['video', 'note', 'audio']);
  });
  it('the cursor line shows source', () => {
    const doc = '![[foto.png|400]]\n\nend';
    expect(widgets(doc, 3)).toEqual([]);
  });
});

describe('Live Preview: embed widgets and editing', () => {
  it('the widget carries the validated size and alignment', () => {
    const doc = '![[foto.png|400|right]]\n\nend';
    const view = mount(doc, doc.length);
    const el = view.dom.querySelector<HTMLElement>('.cm-lp-embed')!;
    expect(el.classList.contains('md-align-right')).toBe(true);
    expect(el.style.getPropertyValue('--md-embed-w')).toBe('400px');
    expect(el.querySelector('img.cm-lp-image')?.getAttribute('data-lumi-src')).toBe('foto.png');
    view.destroy();
  });

  it('a toolbar click is one ranged change of the run only', () => {
    const doc = 'intro ![[x.png]]\n\n![[foto.png|praia|400]]\n\nend';
    const view = mount(doc, doc.length);
    const changes: { from: number; to: number; insert: string }[] = [];
    const orig = view.dispatch.bind(view);
    view.dispatch = ((...specs: Parameters<EditorView['dispatch']>) => {
      const tr = specs[0] as { changes?: { from: number; to: number; insert: string } };
      if (tr?.changes) changes.push(tr.changes);
      return orig(...specs);
    }) as EditorView['dispatch'];
    const block = view.dom.querySelector<HTMLElement>('.cm-lp-embed-block')!;
    block.querySelector<HTMLButtonElement>('button[data-align="center"]')!.click();
    expect(view.state.doc.toString()).toBe('intro ![[x.png]]\n\n![[foto.png|praia|400|center]]\n\nend');
    expect(changes).toEqual([{ from: doc.indexOf('|400') + 4, to: doc.indexOf('|400') + 4, insert: '|center' }]);
    view.destroy();
  });

  it('read-only editors get no toolbar', () => {
    const doc = '![[foto.png|400]]\n\nend';
    const view = mount(doc, doc.length, true);
    expect(view.dom.querySelector('.md-embed-tools')).toBeNull();
    view.destroy();
  });

  it(':imgsize / :imgalign edit the embed on the cursor line', async () => {
    const { Vim, vim, getCM } = await import('@replit/codemirror-vim');
    const { registerVimEx } = await import('./editor-ex.ts');
    registerVimEx();
    const doc = 'a\n![Diagrama](d.png)\nb';
    const view = new EditorView({
      state: EditorState.create({ doc, selection: { anchor: 4 }, extensions: [vim(), markdown({ base: markdownLanguage })] }),
      parent: document.body,
    });
    const cm = getCM(view)! as unknown as Parameters<typeof Vim.handleEx>[0];
    Vim.handleEx(cm, 'imgsize 640x360');
    expect(view.state.doc.toString()).toBe('a\n![Diagrama|640x360](d.png)\nb');
    Vim.handleEx(cm, 'imgalign center');
    expect(view.state.doc.toString()).toBe('a\n![Diagrama|640x360|center](d.png)\nb');
    Vim.handleEx(cm, 'imgsize orig');
    Vim.handleEx(cm, 'imgalign none');
    expect(view.state.doc.toString()).toBe(doc);
    view.destroy();
  });
});
