// @vitest-environment jsdom
//
// LUMI-337: a file in a note is written as a markdown image relative to
// the note, never `![[…]]`. The names and notes are the Mac app's
// (AttachmentsTests.swift `written337`), so both write the same text; what
// is written is read back to the same file by every reader here.

import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { attachmentLink } from '../link-format.ts';
import { renderMarkdown } from '../markdown.ts';
import { computeLivePreview, type LPSpec } from '../live-preview.ts';
import { findEmbeds, planEmbedPatch } from '../embed-edit.ts';
import { LinkIndex, scanLinks } from '../ops/links.ts';
import { scanNote } from '../suggest/scan.ts';
import { FileStore } from './store.ts';
import { hydrateFiles } from './hydrate.ts';
import { parsedState } from '../../test/parsed-state.ts';

const FILES = [
  'attachments/foto.png', 'attachments/foto 2.png', 'attachments/a (1).png', 'attachments/100%.png', 'attachments/a%20b.png',
  'attachments/n#1.png', 'attachments/o quê?.png', 'attachments/a|400.png', 'attachments/[x].png', 'attachments/água.pdf', 'nota/x.mp4',
  'attachments/a<b>.png', 'attachments/p?.png', 'attachments/a`b.png', 'attachments/foto:1.png', 'foto:1.png',
];
const NOTES = ['n.md', 'Projetos/lumi/n.md', 'attachments/n.md'];
const store = (files: string[]) =>
  new FileStore({ listFiles: async () => files.map((path) => ({ path, size: 1, mime: '', sha256: 's', updated_at: '' })), getFile: async () => new Response('x') } as never, { create: () => 'blob:x', revoke: () => {} });

describe('LUMI-337: how a file is written', () => {
  it('is the Mac text, case by case', () => {
    const cases: [string, string | null, string][] = [
      ['attachments/foto.png', 'n.md', '![foto.png](attachments/foto.png)'],
      ['attachments/foto 2.png', 'n.md', '![foto 2.png](<attachments/foto 2.png>)'],
      ['attachments/foto 2.png', 'Projetos/lumi/n.md', '![foto 2.png](<../../attachments/foto 2.png>)'],
      ['attachments/foto.png', 'attachments/n.md', '![foto.png](foto.png)'],
      ['attachments/a (1).png', 'P/n.md', '![a (1).png](<../attachments/a (1).png>)'],
      ['attachments/água.pdf', 'P/n.md', '![água.pdf](../attachments/água.pdf)'],
      ['attachments/100%.png', 'n.md', '![100%.png](attachments/100%.png)'],
      ['attachments/n#1.png', 'n.md', '![n#1.png](attachments/n%231.png)'],
      ['attachments/o quê?.png', 'n.md', '![o quê?.png](<attachments/o quê%3F.png>)'],
      ['attachments/a|400.png', 'n.md', '![a 400.png](attachments/a%7C400.png)'],
      ['attachments/[x].png', 'n.md', '![\\[x\\].png](attachments/[x].png)'],
      ['nota/x.mp4', 'nota/n.md', '![x.mp4](x.mp4)'],
      // The note's path is not known: from the book's root.
      ['attachments/b c.pdf', null, '![b c.pdf](</attachments/b c.pdf>)'],
    ];
    expect(cases.map(([f, n]) => attachmentLink(n, f))).toEqual(cases.map((c) => c[2]));
  });
});

describe.each(NOTES)('LUMI-337: read back from %s', (note) => {
  it.each(FILES)('%s', async (file) => {
    const text = attachmentLink(note, file);
    expect(text).not.toContain('[[');
    const files = [file, 'outra/foto.png'];
    const s = store(files);

    // The reader, alone in its paragraph and in the middle of one.
    for (const doc of [text, `antes ${text} depois`]) {
      const root = document.createElement('div');
      root.innerHTML = renderMarkdown(doc);
      await hydrateFiles(root, { store: s, vaultID: 'v', notePath: note });
      expect(root.querySelector<HTMLElement>('[data-lumi-path]')?.dataset.lumiPath, root.innerHTML).toBe(file);
      expect(root.querySelector('[data-w]')).toBeNull(); // nothing in the name is a size
    }

    // The editor's preview.
    const st: EditorState = parsedState({ doc: `x\n\n${text}\n`, selection: { anchor: 0 }, extensions: [markdown({ base: markdownLanguage })] });
    const w = computeLivePreview(st).find((x): x is Extract<LPSpec, { type: 'widget' }> => x.type === 'widget')?.widget as { src: string; embed: { block: boolean; params: object } };
    // CodeMirror reads no `\<` in a destination: such a name stays text here.
    if (!file.includes('<')) {
      expect(w.embed).toMatchObject({ block: true, params: {} });
      expect((await s.resolve('v', note, w.src))?.path).toBe(file);
    }

    // Its toolbar: only the name's end changes.
    expect(findEmbeds(text)).toHaveLength(1);
    const ch = planEmbedPatch(text, text, 0, { size: '300' })!;
    expect(text.slice(0, ch.from) + ch.insert + text.slice(ch.to)).toBe(text.replace('](', '|300]('));

    // The server's rule for what a note uses, and for a note that moves.
    const [l] = scanLinks(text, 0);
    expect(new LinkIndex([note, ...files]).resolveMarkdown(note, l.dest)).toBe(file);
    expect(scanNote(text, note).media).toEqual([file]);
  });
});

it('a backtick in the name starts no code: not in the text, nor with its own path', () => {
  expect(attachmentLink('n.md', 'attachments/a`b.png')).toBe('![a\\`b.png](attachments/a%60b.png)');
});

it('the preview reads the backslash escapes of a destination written elsewhere', () => {
  const st: EditorState = parsedState({ doc: 'x\n\n![a](img/a\\(1.png)\n', selection: { anchor: 0 }, extensions: [markdown({ base: markdownLanguage })] });
  const w = computeLivePreview(st).find((x): x is Extract<LPSpec, { type: 'widget' }> => x.type === 'widget')?.widget as { src: string };
  expect(w.src).toBe('img/a(1.png');
});

it('a published book says the same of both forms: files are not in it', async () => {
  const chip = async (doc: string) => {
    const root = document.createElement('div');
    root.innerHTML = renderMarkdown(doc);
    await hydrateFiles(root, { vaultID: null });
    return root.querySelector('.md-file-missing')?.textContent;
  };
  const now = await chip(attachmentLink('P/n.md', 'attachments/foto 2.png'));
  expect(now).toContain('foto 2.png');
  expect(now).toBe(await chip('![[attachments/foto 2.png]]'));
});
