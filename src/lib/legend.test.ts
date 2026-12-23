import { describe, it, expect, afterEach } from 'vitest';
import { setLocale } from './i18n/core.svelte.ts';
import { legendFor, describeRhs, contextForVimMode, fitLegend, explorerLegend } from './legend.ts';

const keys = (items: { keys: string }[]) => items.map((i) => i.keys);

describe('legendFor', () => {
  it('home and reader basics: the floating explorer is the way to navigate', () => {
    expect(keys(legendFor('home')).slice(0, 4)).toEqual(['-', 'Esc', 'a', 'gb']);
    expect(legendFor('home')[0].do).toBe('app:explorer');
    expect(keys(legendFor('reader'))).toEqual(expect.arrayContaining(['j k', 'e i', '- h', 'q']));
    expect(keys(legendFor('float'))).toEqual(expect.arrayContaining(['j k', 'h l', '⏎', '⌃v', '⌃s', 'a', 'r', 'd', 'y p', '/', '.', 'zp', 'H L', 'gb', '?', 'Esc']));
    expect(keys(legendFor('books'))).toEqual(expect.arrayContaining(['⏎ l', 'o', 'Tab', 'g1–9', 'a']));
    expect(keys(legendFor('books'))).not.toContain('h');
  });
  it('explorer footer legend: one set per state, core first, every key clickable', () => {
    const files = explorerLegend('files');
    expect(keys(files).slice(0, 6)).toEqual(['j k', 'h l', '⏎', '⌃v', '⌃s', 'Esc']);
    expect(files.every((i) => !!i.do)).toBe(true);
    expect(keys(explorerLegend('filter'))).toEqual(expect.arrayContaining(['⏎', 'Esc']));
    expect(keys(explorerLegend('prompt'))).toEqual(expect.arrayContaining(['⏎', 'Esc']));
    expect(keys(explorerLegend('confirm'))).toEqual(['y ⏎', 'n Esc']);
    // Same fitting as the bottom legend: a narrow footer keeps the core.
    const w = files.map((i) => (i.keys.length + i.label.length) * 6.6 + 6);
    const narrow = fitLegend(w, 360, 16, 34);
    expect(narrow.overflow).toBe(true);
    expect(narrow.shown.slice(0, 3)).toEqual([0, 1, 2]);
  });
  it('pending chords and counts in the shell', () => {
    expect(keys(legendFor('home', 'g'))).toEqual(['gg', 'ge', 'gh', 'gb', 'g1–9']);
    expect(keys(legendFor('reader', 'z'))).toEqual(['zh']);
    expect(keys(legendFor('home', '5'))).toEqual(['5j', '5k', 'Esc']);
    expect(keys(legendFor('home', '5g'))).toEqual(['gg', 'ge', 'gh', 'gb', 'g1–9']);
  });
  it('vim modes', () => {
    expect(keys(legendFor('normal'))).toContain(':q');
    expect(keys(legendFor('normal', null, { leader: '<Space>' }))).toContain('<Space>l');
    expect(keys(legendFor('insert', null, { escapeSequences: ['jj'] }))[0]).toBe('Esc jj');
    expect(keys(legendFor('visual'))).toContain('⌘K');
    expect(keys(legendFor('normal', 'g'))).toContain('gg');
    expect(keys(legendFor('normal', 'z')).slice(0, 4)).toEqual(['zz', 'zt', 'zb', 'za']);
    expect(keys(legendFor('normal', 'd'))).toContain('dd');
    expect(keys(legendFor('normal', '3'))).toContain('3j');
  });
  it('normal, leader pending: a map of two modes is one item (each item is a key of the list drawn)', () => {
    const map = { keys: 'l', rhs: ':link<CR>' };
    const items = legendFor('normal', '\\', { leader: '\\', leaderMaps: [map, { keys: 'w', rhs: ':w<CR>' }, map] });
    expect(keys(items)).toEqual(['\\l', '\\w']);
  });
  it('leader pending lists the leader maps', () => {
    const items = legendFor('normal', ',', { leader: ',', leaderMaps: [{ keys: 'w', rhs: ':w<CR>' }, { keys: 'l', rhs: ':link<CR>' }] });
    expect(items.map((i) => [i.keys, i.label, i.do])).toEqual([[',w', 'salvar', 'ex:w'], [',l', 'inserir link', 'ex:link']]);
  });
  it('overlays', () => {
    expect(keys(legendFor('palette'))).toContain('⏎');
    expect(keys(legendFor('books'))).toContain('g1–9');
  });
});

describe('legendFor — panes and the split preview reader', () => {
  it('the focused split preview has its own context', () => {
    const items = legendFor('preview');
    expect(keys(items).slice(0, 6)).toEqual(['j k', 'd u', '{ }', '/', 'f', 'q ⌃h']);
    expect(items.find((i) => i.keys === 'q ⌃h')?.do).toBe('preview:back');
    expect(items.every((i) => !i.do || /^(preview|app):/.test(i.do))).toBe(true);
  });
  it('preview chords and counts', () => {
    expect(keys(legendFor('preview', 'g'))).toEqual(['gg']);
    expect(keys(legendFor('preview', ']'))).toEqual(['[[', ']]']);
    expect(keys(legendFor('preview', '3'))).toEqual(['3j', '3}', 'Esc']);
  });
  it('Ctrl-w pending lists the window commands in any context', () => {
    for (const ctx of ['home', 'reader', 'normal', 'visual', 'preview'] as const) {
      expect(keys(legendFor(ctx, '⌃w'))).toEqual(['v', 's', 'h j k l', 'q', 'o', 'z', '=', 'f ⏎', 'F', 'w', 'p', '< > + -', 'Esc']);
    }
  });
  it('a panes hint only when there is more than one pane', () => {
    expect(keys(legendFor('reader'))).not.toContain('⌃h ⌃l');
    expect(keys(legendFor('reader', null, { panes: true }))).toContain('⌃h ⌃l');
    expect(keys(legendFor('normal', null, { panes: true }))).toContain('⌃h ⌃l');
    // With the split preview showing, normal mode points at it.
    const n = legendFor('normal', null, { panes: true, source: true, split: true });
    expect(n.find((i) => i.keys === '⌃l')).toMatchObject({ label: 'ler a prévia', do: 'app:readPreview' });
    expect(keys(n)).not.toContain('⌃h ⌃l');
  });
});

describe('helpers', () => {
  it('describeRhs', () => {
    expect(describeRhs(':w<CR>')).toBe('salvar');
    expect(describeRhs(':Foo bar<CR>')).toBe(':Foo bar');
    expect(describeRhs('ggVG')).toBe('ggVG');
  });
  it('contextForVimMode', () => {
    expect(contextForVimMode('insert')).toBe('insert');
    expect(contextForVimMode('visual', 'linewise')).toBe('visual');
    expect(contextForVimMode('normal')).toBe('normal');
    expect(contextForVimMode(undefined)).toBe('normal');
  });
});

describe('fitLegend', () => {
  it('shows everything when it fits (no overflow)', () => {
    expect(fitLegend([50, 60, 70], 200, 10)).toEqual({ shown: [0, 1, 2], overflow: false });
    expect(fitLegend([50, 60, 70], 200, 10).shown).toHaveLength(3);
  });
  it('fills in priority order and reserves room for the overflow marker', () => {
    // 100 + 16 + 100 = 216 > 200 → reserve 20: room = 200 - 20 - 16 = 164.
    expect(fitLegend([100, 100, 30], 200, 16, 20)).toEqual({ shown: [0, 30 > 0 ? 2 : 1], overflow: true });
  });
  it('skips a wide item but keeps smaller lower-priority ones', () => {
    const r = fitLegend([80, 200, 40, 40], 220, 10, 0);
    expect(r.shown).toEqual([0, 2, 3]);
    expect(r.overflow).toBe(true);
  });
  it('shows nothing when there is no room', () => {
    expect(fitLegend([80, 90], 10, 8, 10)).toEqual({ shown: [], overflow: true });
  });
  it('a wide window shows the extras (marks, registers, folds)', () => {
    const items = legendFor('normal', null, { source: true, split: true });
    // ~6.6px per mono char at 11px + the 6px key/label gap.
    const widths = items.map((i) => (i.keys.length + i.label.length) * 6.6 + 6);
    // pt-BR labels are the longest; a wide (3000 px) window still fits all.
    const wide = fitLegend(widths, 3000, 16);
    expect(wide.overflow).toBe(false);
    expect(items.map((i) => i.keys)).toEqual(expect.arrayContaining(['za', '"a', '\\p']));
    const narrow = fitLegend(widths, 600, 16, 24);
    expect(narrow.overflow).toBe(true);
    expect(narrow.shown[0]).toBe(0);
    expect(narrow.shown.length).toBeLessThan(items.length);
  });
  it('items with actions are clickable in every main context', () => {
    for (const ctx of ['home', 'reader', 'normal', 'insert', 'visual'] as const) {
      expect(legendFor(ctx).filter((i) => i.do).length).toBeGreaterThan(3);
    }
  });
});

describe('settings key labels', () => {
  it('no context advertises ⌘, / Ctrl+, (browser preferences); settings is `,`', () => {
    const ctxs = ['home', 'reader', 'normal', 'insert', 'visual', 'palette', 'books', 'float'] as const;
    for (const c of ctxs) {
      for (const it of legendFor(c, null, {})) expect(it.keys).not.toMatch(/[⌘⌃]⇧?,|Ctrl\+,/);
    }
    expect(legendFor('home', null, {}).some((i) => i.keys === ',' && i.label === 'ajustes')).toBe(true);
  });
});


describe('legend in English', () => {
  afterEach(async () => {
    await setLocale('pt-BR');
  });
  it('labels and tips follow the active language, live', async () => {
    const pt = legendFor('reader');
    expect(pt.find((i) => i.keys === 'e i')?.label).toBe('editar');
    await setLocale('en');
    // The same item objects re-read the catalog.
    expect(pt.find((i) => i.keys === 'e i')?.label).toBe('edit');
    expect(legendFor('home').find((i) => i.keys === ',')?.label).toBe('settings');
    expect(legendFor('home', '5').map((i) => i.label)).toEqual(['down 5', 'up 5', 'cancel']);
    expect(legendFor('float').find((i) => i.keys === '⌃v')?.tip).toBe('Open in a split on the right (or drag the row to a pane edge)');
    expect(explorerLegend('filter')[0]).toMatchObject({ keys: 'type', label: 'filter' });
    expect(describeRhs(':w<CR>')).toBe('save');
  });
});
