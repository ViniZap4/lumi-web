// @vitest-environment jsdom
// English rendering of the note surfaces: view switch labels, link and
// diagram labels, the links dialog, Live Preview task labels and the
// relative copy around them. pt-BR stays the default (test setup).
import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { setLocale } from './core.svelte.ts';
import { registerStructuredViews } from '../structured-views.ts';
import { viewsFor } from '../note-views.ts';
import { ambiguousTitle } from '../link-ambiguous.ts';
import { mermaidLabel } from '../mermaid-detect.ts';
import { fileErrorText } from '../attachments/store.ts';
import { TABLE_MENU } from '../table-commands.ts';
import { renderBlocks } from '../markdown.ts';
import LinksDialog from '../../components/LinksDialog.svelte';
import type { LinksDialog as Dlg } from '../../views/vault/links.svelte.ts';

registerStructuredViews();

afterEach(async () => {
  await setLocale('pt-BR');
  document.body.innerHTML = '';
});

describe('note surfaces in English', () => {
  it('view switch, links, diagrams, files and table menu', async () => {
    const board = { path: 'b.md', frontmatter: { 'kanban-plugin': 'board' } };
    expect(viewsFor(board).map((v) => v.label)).toEqual(['Quadro', 'Nota']);
    await setLocale('en');
    expect(viewsFor(board).map((v) => v.label)).toEqual(['Board', 'Note']);
    expect(viewsFor({ path: 'map.canvas' }).map((v) => v.label)).toEqual(['Canvas', 'Source']);
    expect(ambiguousTitle(2)).toBe('Ambiguous: 2 notes with this name — convert to an explicit link');
    expect(mermaidLabel('pie title Pets\n"Dogs": 3')).toBe('Pie chart: Pets');
    expect(fileErrorText(413)).toBe('file larger than 25 MB');
    expect(TABLE_MENU[0].label).toBe('Row above');
  });

  it('rendered markdown chrome follows the language (cache keyed by locale)', async () => {
    const md = '# Title\n\nText[^1].\n\n[^1]: a note';
    expect(renderBlocks(md).map((b) => b.html).join('')).toContain('Copiar link para este título');
    await setLocale('en');
    const html = renderBlocks(md).map((b) => b.html).join('');
    expect(html).toContain('Copy link to this heading');
    expect(html).toContain('aria-label="Footnotes"');
  });

  it('the links dialog', async () => {
    await setLocale('en');
    const dialog: Dlg = { kind: 'convert', scope: 'book', title: 'Ideas', converted: 3, notesChanged: 2, skipped: [{ text: '[[x]]', reason: 'missing', note: 'a.md', line: 4 } as never], busy: false, error: null, run: async () => {} };
    const target = document.createElement('div');
    document.body.append(target);
    const c = mount(LinksDialog, { target, props: { dialog, onclose: () => {} } });
    flushSync();
    const text = target.textContent ?? '';
    expect(text).toContain('Convert wikilinks to markdown links');
    expect(text).toContain('Whole book · Ideas');
    expect(text).toContain('3 links');
    expect(text).toContain('become');
    expect(text).toContain('2 notes');
    expect(text).toContain('1 link stays as is');
    expect(text).toContain('note not found');
    expect(text).toContain('Cancel');
    expect(text).toContain('Convert');
    unmount(c);
  });
});
