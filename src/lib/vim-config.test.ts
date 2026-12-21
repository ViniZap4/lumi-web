// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { planVimMappings, applyVimConfig, effectiveSettings, feedLeader, _resetVimConfigForTests, type VimApiLike } from './vim-config.ts';
import { defaultSettings } from './editor-settings.ts';
import { TABLE_CHORDS, tableExOf } from './table-commands.ts';

// The table group (SPEC-KEYMAP §4.2): `<leader>|` + a key, after the others.
const TABLE = Object.entries(TABLE_CHORDS).map(([k, c]) => ({ lhs: `<F35>|${k === '<' ? '<lt>' : k}`, rhs: `:table ${tableExOf(c)}<CR>`, key: k }));
// Then the link-copy group (SPEC-KEYMAP `Space y`, SPEC-PARTE2 §14).
// Then templates and tasks (SPEC-TEMPLATES §6.2): `nt`, `it`, `tn`, `tt`.
const COPY = [
  { lhs: '<F35>yh', rhs: ':copylink heading<CR>', key: 'yh' },
  { lhs: '<F35>yb', rhs: ':copylink block<CR>', key: 'yb' },
  { lhs: '<F35>nt', rhs: ':lumirun new-from-template<CR>', key: 'nt' },
  { lhs: '<F35>it', rhs: ':lumirun insert-template<CR>', key: 'it' },
  { lhs: '<F35>tn', rhs: ':lumirun task-promote<CR>', key: 'tn' },
  // Cancel / repeat (SPEC-QUADRO-VIVO §9.2, §9.3): `tc`, `tr`.
  { lhs: '<F35>tc', rhs: ':lumirun task-cancel<CR>', key: 'tc' },
  { lhs: '<F35>tr', rhs: ':lumirun task-recurrence<CR>', key: 'tr' },
  { lhs: '<F35>tt', rhs: ':lumirun task-toggle<CR>', key: 'tt' },
  // The account switcher (SPEC-KEYMAP §4.15), in VISUAL too.
  { lhs: '<F35>u', rhs: ':lumirun account-switch<CR>', key: 'u' },
  { lhs: '<F35>u', rhs: ':lumirun account-switch<CR>', key: 'u', ctx: 'visual' },
  // The open book's settings (SPEC-KEYMAP §4.16), in VISUAL too.
  { lhs: '<F35>b', rhs: ':lumirun book-settings<CR>', key: 'b' },
  { lhs: '<F35>b', rhs: ':lumirun book-settings<CR>', key: 'b', ctx: 'visual' },
  // Navigation (SPEC-NAVEGACAO): history, hint mode, new windows.
  { lhs: '<F35>[', rhs: ':lumirun nav-back<CR>', key: '[' },
  { lhs: '<F35>]', rhs: ':lumirun nav-forward<CR>', key: ']' },
  { lhs: '<F35>h', rhs: ':lumirun hints<CR>', key: 'h' },
  { lhs: '<F35>H', rhs: ':lumirun hints-split<CR>', key: 'H' },
  { lhs: '<F35>wN', rhs: ':lumirun window-new<CR>', key: 'wN' },
  { lhs: '<F35>wT', rhs: ':lumirun window-open-note<CR>', key: 'wT' },
];
const ctxOf = (t: object): string => (t as { ctx?: string }).ctx ?? 'normal';
const TABLE_MAPS = [...TABLE, ...COPY].map((t) => `map ${ctxOf(t)} ${t.lhs} ${t.rhs}`);
const TABLE_UNMAPS = [...TABLE, ...COPY].map((t) => `unmap ${ctxOf(t)} ${t.lhs}`);
const TABLE_PLANNED = [
  ...TABLE.map((t) => ({ lhs: t.lhs, rhs: t.rhs, ctx: 'normal', noremap: false, source: 'default', display: `\\|${t.key}` })),
  ...COPY.map((t) => ({ lhs: t.lhs, rhs: t.rhs, ctx: ctxOf(t), noremap: false, source: 'default', display: `\\${t.key}` })),
];

class FakeVim implements VimApiLike {
  log: string[] = [];
  options: Record<string, unknown> = {};
  throwOn = new Set<string>();
  map(lhs: string, rhs: string, ctx?: string) {
    if (this.throwOn.has(lhs)) throw new Error('bad');
    this.log.push(`map ${ctx} ${lhs} ${rhs}`);
  }
  noremap(lhs: string, rhs: string, ctx?: string) { this.log.push(`noremap ${ctx} ${lhs} ${rhs}`); }
  unmap(lhs: string, ctx?: string) { this.log.push(`unmap ${ctx} ${lhs}`); return true; }
  setOption(name: string, value: unknown) { this.options[name] = value; }
}

beforeEach(() => _resetVimConfigForTests());

// lumi's pane defaults (SPEC-PARTE2): <leader>e, -, gf, K.
const MORE_MAPS = ['map normal <F35>e :explore<CR>', 'map normal <F35>z :zen<CR>', 'map normal <F35>; :lumi<CR>', 'map normal - :explore<CR>', 'map normal gf :follow<CR>', 'map normal K :hover<CR>', 'map normal gS :taskstatus<CR>', ...TABLE_MAPS];
const MORE_UNMAPS = ['unmap normal <F35>e', 'unmap normal <F35>z', 'unmap normal <F35>;', 'unmap normal -', 'unmap normal gf', 'unmap normal K', 'unmap normal gS', ...TABLE_UNMAPS];

describe('planVimMappings', () => {
  it('escape sequences become insert-mode maps to <Esc>', () => {
    expect(planVimMappings({ escapeSequences: ['jk', 'ff'], mappings: [] })).toEqual([
      { lhs: 'jk', rhs: '<Esc>', ctx: 'insert', noremap: false, source: 'escape' },
      { lhs: 'ff', rhs: '<Esc>', ctx: 'insert', noremap: false, source: 'escape' },
      { lhs: '<F35>l', rhs: ':link<CR>', ctx: 'normal', noremap: false, source: 'default', display: '\\l' },
      { lhs: '<F35>p', rhs: ':preview split<CR>', ctx: 'normal', noremap: false, source: 'default', display: '\\p' },
      { lhs: '<F35>e', rhs: ':explore<CR>', ctx: 'normal', noremap: false, source: 'default', display: '\\e' },
      { lhs: '<F35>z', rhs: ':zen<CR>', ctx: 'normal', noremap: false, source: 'default', display: '\\z' },
      { lhs: '<F35>;', rhs: ':lumi<CR>', ctx: 'normal', noremap: false, source: 'default', display: '\\;' },
      { lhs: '-', rhs: ':explore<CR>', ctx: 'normal', noremap: false, source: 'default' },
      { lhs: 'gf', rhs: ':follow<CR>', ctx: 'normal', noremap: false, source: 'default' },
      { lhs: 'K', rhs: ':hover<CR>', ctx: 'normal', noremap: false, source: 'default' },
      { lhs: 'gS', rhs: ':taskstatus<CR>', ctx: 'normal', noremap: false, source: 'default' },
      ...TABLE_PLANNED,
    ]);
  });
  it('appends user mappings; first wins on duplicate (mode, lhs)', () => {
    const plan = planVimMappings({
      escapeSequences: ['jk'],
      mappings: [
        { mode: 'insert', lhs: 'jk', rhs: 'x', noremap: true },
        { mode: 'normal', lhs: 'H', rhs: '^', noremap: true },
      ],
    });
    expect(plan.map((p) => `${p.ctx}:${p.lhs}->${p.rhs}`)).toEqual(['insert:jk-><Esc>', 'normal:H->^', 'normal:<F35>l->:link<CR>', 'normal:<F35>p->:preview split<CR>', 'normal:<F35>e->:explore<CR>', 'normal:<F35>z->:zen<CR>', 'normal:<F35>;->:lumi<CR>', 'normal:-->:explore<CR>', 'normal:gf->:follow<CR>', 'normal:K->:hover<CR>', 'normal:gS->:taskstatus<CR>', ...[...TABLE, ...COPY].map((t) => `${ctxOf(t)}:${t.lhs}->${t.rhs}`)]);
  });
});

describe('applyVimConfig', () => {
  it('maps, sets the timeout, and unmaps the previous set on re-apply', () => {
    const v = new FakeVim();
    applyVimConfig(v, { ...defaultSettings(), escapeSequences: ['jk'], escapeTimeout: 300, mappings: [{ mode: 'normal', lhs: 'H', rhs: '^', noremap: true }] });
    expect(v.log).toEqual(['map insert jk <Esc>', 'noremap normal H ^', 'map normal <F35>l :link<CR>', 'map normal <F35>p :preview split<CR>', ...MORE_MAPS]);
    expect(v.options.insertModeEscKeysTimeout).toBe(300);
    v.log = [];
    applyVimConfig(v, { ...defaultSettings(), escapeSequences: ['ff'] });
    expect(v.log).toEqual(['unmap insert jk', 'unmap normal H', 'unmap normal <F35>l', 'unmap normal <F35>p', ...MORE_UNMAPS, 'map insert ff <Esc>', 'map normal <F35>l :link<CR>', 'map normal <F35>p :preview split<CR>', ...MORE_MAPS]);
  });
  it('skips mappings the engine rejects', () => {
    const v = new FakeVim();
    v.throwOn.add('jk');
    const applied = applyVimConfig(v, { ...defaultSettings(), escapeSequences: ['jk', 'jj'] });
    expect(applied.map((a) => a.lhs)).toEqual(['jj', '<F35>l', '<F35>p', '<F35>e', '<F35>z', '<F35>;', '-', 'gf', 'K', 'gS', ...[...TABLE, ...COPY].map((t) => t.lhs)]);
  });

  it('applies vimrc maps (all-mode maps without a context) and the vimrc leader', () => {
    const v = new FakeVim();
    const vimrc = 'let mapleader=" "\nnnoremap <leader>w :w<CR>\nmap Y y$\ninoremap jj <Esc>';
    applyVimConfig(v, { ...defaultSettings(), vimrc });
    expect(v.log).toEqual([
      'noremap normal <F35>w :w<CR>',
      'map undefined Y y$',
      'noremap insert jj <Esc>',
      'map normal <F35>l :link<CR>',
      'map normal <F35>p :preview split<CR>', ...MORE_MAPS,
    ]);
  });

  it('unmaps vimrc maps removed on re-apply (and ex aliases without a context)', () => {
    const v = new FakeVim();
    applyVimConfig(v, { ...defaultSettings(), vimrc: 'nnoremap H ^\nmap :W :write\ninoremap jj <Esc>' });
    v.log = [];
    applyVimConfig(v, { ...defaultSettings(), vimrc: 'inoremap jj <Esc>' });
    expect(v.log).toEqual([
      'unmap normal H',
      'unmap undefined :W',
      'unmap insert jj',
      'unmap normal <F35>l',
      'unmap normal <F35>p', ...MORE_UNMAPS,
      'noremap insert jj <Esc>',
      'map normal <F35>l :link<CR>',
      'map normal <F35>p :preview split<CR>', ...MORE_MAPS,
    ]);
  });

  it('a vimrc `unmap` drops the mapping it follows', () => {
    const v = new FakeVim();
    applyVimConfig(v, { ...defaultSettings(), vimrc: 'nnoremap H ^\nnunmap H' });
    expect(v.log).toEqual(['map normal <F35>l :link<CR>', 'map normal <F35>p :preview split<CR>', ...MORE_MAPS]);
  });

  it('vimrc can rebind the default <leader>l', () => {
    const plan = planVimMappings({ escapeSequences: [], mappings: [], vimrc: 'nnoremap <leader>l :q<CR>' });
    expect(plan.filter((p) => p.lhs === '<F35>l')).toEqual([{ lhs: '<F35>l', rhs: ':q<CR>', ctx: 'normal', noremap: true, source: 'vimrc', display: '\\l' }]);
  });

  it('ignores the vimrc while vim is off', () => {
    const v = new FakeVim();
    applyVimConfig(v, { ...defaultSettings(), vim: false, vimrc: 'nnoremap H ^' });
    expect(v.log).toEqual(['map normal <F35>l :link<CR>', 'map normal <F35>p :preview split<CR>', ...MORE_MAPS]);
  });
});

describe('effectiveSettings', () => {
  it('vimrc `set` options override the device settings while vim is on', () => {
    const s = { ...defaultSettings(), vimrc: 'set number norelativenumber nowrap ts=2 sw=8 noexpandtab' };
    const e = effectiveSettings(s);
    expect(e.lineNumbers).toBe(true);
    expect(e.relativeLineNumbers).toBe(false);
    expect(e.lineWrapping).toBe(false);
    expect(e.tabSize).toBe(2);
    expect(e.indentWidth).toBe(8);
    expect(e.indentWithSpaces).toBe(false);
    expect([...e.overridden].sort()).toEqual(['lineNumbers', 'lineWrapping', 'relativeLineNumbers', 'tabSize']);
    const off = effectiveSettings({ ...s, vim: false });
    expect(off.lineNumbers).toBe(false);
    expect(off.overridden).toEqual([]);
  });
  it('indent width follows tabstop when shiftwidth is unset', () => {
    const e = effectiveSettings({ ...defaultSettings(), vimrc: 'set tabstop=8' });
    expect(e.indentWidth).toBe(8);
    expect(e.indentWithSpaces).toBe(true);
  });
});

describe('real vim engine', () => {
  it('a mapped `jk` leaves insert mode and removes the typed `j`; lone `j` types', async () => {
    const { EditorView } = await import('@codemirror/view');
    const { EditorState } = await import('@codemirror/state');
    const { vim, Vim, getCM } = await import('@replit/codemirror-vim');
    applyVimConfig(Vim as unknown as VimApiLike, { ...defaultSettings(), escapeSequences: ['jk'] });
    const view = new EditorView({ state: EditorState.create({ doc: 'ab', extensions: [vim()] }), parent: document.body });
    const cm = getCM(view)!;
    view.dispatch({ selection: { anchor: 2 } });
    Vim.handleKey(cm, 'A', 'user'); // append → insert mode at end
    expect(cm.state.vim!.insertMode).toBe(true);
    // Partial match: vim lets the browser type `j` (simulated here).
    expect(Vim.handleKey(cm, 'j', 'user')).toBeFalsy();
    view.dispatch({ changes: { from: view.state.doc.length, insert: 'j' }, selection: { anchor: 3 } });
    Vim.handleKey(cm, 'k', 'user');
    expect(cm.state.vim!.insertMode).toBe(false);
    expect(view.state.doc.toString()).toBe('ab');
    applyVimConfig(Vim as unknown as VimApiLike, defaultSettings());
    view.destroy();
  });

  it('a vimrc `inoremap jj <Esc>` and leader map work in the real engine', async () => {
    const { EditorView } = await import('@codemirror/view');
    const { EditorState } = await import('@codemirror/state');
    const { vim, Vim, getCM } = await import('@replit/codemirror-vim');
    let linked = 0;
    Vim.defineEx('link', 'link', () => { linked++; });
    applyVimConfig(Vim as unknown as VimApiLike, { ...defaultSettings(), vimrc: 'let mapleader = " "\nnnoremap <leader>x dd' });
    const view = new EditorView({ state: EditorState.create({ doc: 'one\ntwo', extensions: [vim()] }), parent: document.body });
    const cm = getCM(view)!;
    const leader = (k: string) => {
      if (!feedLeader((t) => Vim.handleKey(cm, t, 'user'), cm.state.vim, k === ' ' ? '<Space>' : k, '<Space>')) Vim.handleKey(cm, k, 'user');
    };
    leader(' ');
    leader('x');
    expect(view.state.doc.toString()).toBe('two');
    leader(' ');
    leader('l');
    expect(linked).toBe(1);
    // Re-apply without the vimrc: the leader map is gone again.
    applyVimConfig(Vim as unknown as VimApiLike, defaultSettings());
    expect(feedLeader(() => {}, cm.state.vim, '<Space>', '\\')).toBe(false);
    view.destroy();
  });
});
