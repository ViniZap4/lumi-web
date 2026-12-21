import { describe, it, expect } from 'vitest';
import { openCmdline, openLeader, runShellCommand, setCmdlineOpener, setCommandRunner, spaceChordStep, type ShellOpen } from './cmdline.ts';
import { leaderCommand, type PaletteCommand } from './palette.ts';

describe('cmdline', () => {
  it('opens through the registered shell only', () => {
    expect(openCmdline()).toBe(false);
    let n = 0;
    const off = setCmdlineOpener(() => n++);
    expect(openCmdline()).toBe(true);
    expect(n).toBe(1);
    off();
    expect(openCmdline()).toBe(false);
  });

  it('Space ; chord: Space arms, ; opens, anything else replays the Space', () => {
    expect(spaceChordStep(false, '<Space>')).toBe('arm');
    expect(spaceChordStep(false, ';')).toBe('pass');
    expect(spaceChordStep(false, 'j')).toBe('pass');
    expect(spaceChordStep(true, ';')).toBe('cmdline');
    expect(spaceChordStep(true, 'j')).toBe('replay');
    expect(spaceChordStep(true, '<Space>')).toBe('replay');
    expect(spaceChordStep(true, null)).toBe('replay');
  });

  it('Space n in the editor hands the leader tree to the palette (Space n k = new board)', () => {
    expect(spaceChordStep(true, 'n')).toBe('leader');
    expect(spaceChordStep(false, 'n')).toBe('pass');
    const seen: ShellOpen[] = [];
    const off = setCmdlineOpener((o) => seen.push(o));
    expect(openLeader('n')).toBe(true);
    expect(openCmdline()).toBe(true);
    expect(seen).toEqual([{ mode: 'leader', keys: 'n' }, { mode: 'command' }]);
    off();
    expect(openLeader('n')).toBe(false);
  });

  it('palette leader sequences run only on an exact whole query', () => {
    const cmds: PaletteCommand[] = [
      { id: 'new', title: 'New note…', leader: 'nn', run: () => {} },
      { id: 'new-board', title: 'Novo quadro (kanban)…', leader: 'nk', run: () => {} },
      { id: 'x', title: 'Other', run: () => {} },
    ];
    expect(leaderCommand(cmds, 'nk')?.id).toBe('new-board');
    expect(leaderCommand(cmds, 'nn')?.id).toBe('new');
    expect(leaderCommand(cmds, 'n')).toBeNull();
    expect(leaderCommand(cmds, 'nkx')).toBeNull();
    expect(leaderCommand(cmds, 'kanban')).toBeNull();
  });

  it('Space u: one letter runs only as the first key after the Space leader', () => {
    const cmds: PaletteCommand[] = [{ id: 'account-switch', title: 'Trocar de conta…', leader: 'u', run: () => {} }];
    expect(leaderCommand(cmds, 'u', true)?.id).toBe('account-switch');
    expect(leaderCommand(cmds, 'u')).toBeNull();
    expect(leaderCommand(cmds, 'n', true)).toBeNull();
    expect(leaderCommand(cmds, '', true)).toBeNull();
  });

  it('the editor: Space u in NORMAL and VISUAL; in VISUAL every other leader key replays', () => {
    expect(spaceChordStep(true, 'u')).toBe('accounts');
    expect(spaceChordStep(true, 'u', true)).toBe('accounts');
    expect(spaceChordStep(false, 'u', true)).toBe('pass');
    for (const k of ['n', 'g', 'i', 't', 'y', '|', 'j']) expect(spaceChordStep(true, k, true)).toBe('replay');
  });

  it('Space b: one letter runs only as the first key after the Space leader', () => {
    const cmds: PaletteCommand[] = [{ id: 'book-settings', title: 'Configurações do livro', leader: 'b', run: () => {} }];
    expect(leaderCommand(cmds, 'b', true)?.id).toBe('book-settings');
    expect(leaderCommand(cmds, 'b')).toBeNull();
    expect(leaderCommand(cmds, '', true)).toBeNull();
    expect(spaceChordStep(true, 'b')).toBe('book');
    expect(spaceChordStep(true, 'b', true)).toBe('book');
    expect(spaceChordStep(false, 'b', true)).toBe('pass');
  });

  it('Space i / Space t hand the leader to the palette (`Space i t`, `Space t n`, SPEC-TEMPLATES)', () => {
    expect(spaceChordStep(true, 'i')).toBe('leader');
    expect(spaceChordStep(true, 't')).toBe('leader');
  });

  it('runs palette commands by id through the registered shell (`:lumirun`)', () => {
    expect(runShellCommand('insert-template')).toBe(false);
    const ran: string[] = [];
    const off = setCommandRunner((id) => (id === 'insert-template' ? (ran.push(id), true) : false));
    expect(runShellCommand('insert-template')).toBe(true);
    expect(runShellCommand('nope')).toBe(false);
    off();
    expect(runShellCommand('insert-template')).toBe(false);
    expect(ran).toEqual(['insert-template']);
  });
});
