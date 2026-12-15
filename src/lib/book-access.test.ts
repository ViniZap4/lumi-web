import { describe, expect, it } from 'vitest';
import { accessLevel, bookGroup, readOnlyBook, rowWord, sealed, viaText } from './book-access.ts';

describe('access level (SPEC-PARTE2 §2.2)', () => {
  it('derives the first matching level', () => {
    expect(accessLevel({ mirror: true, can_edit: true, role: 'Admin' })).toBe('mirror');
    expect(accessLevel({ can_edit: false, role: 'Commenter' })).toBe('comments');
    expect(accessLevel({ can_edit: false, role: 'Viewer' })).toBe('read');
    expect(accessLevel({ can_edit: false, role: 'Revisor' })).toBe('read');
    expect(accessLevel({ can_edit: true, role: 'Admin' })).toBe('admin');
    expect(accessLevel({ can_edit: true, role: 'Editor', owner: true })).toBe('admin');
    expect(accessLevel({ can_edit: true, role: 'Editor' })).toBe('edit');
    // A custom role the client does not know falls back on can_edit.
    expect(accessLevel({ can_edit: true, role: 'Escritor' })).toBe('edit');
    expect(accessLevel({})).toBe('edit');
  });
  it('seal and row word', () => {
    expect(['mirror', 'comments', 'read', 'admin', 'edit'].map((l) => sealed(l as never))).toEqual([true, true, true, false, false]);
    expect(['mirror', 'comments', 'read', 'admin', 'edit'].map((l) => rowWord(l as never))).toEqual(['mirror', 'comments', null, null, 'edit']);
  });
  it('ignores unknown group kinds', () => {
    expect(bookGroup({ kind: 'org', name: 'Acme' })).toEqual({ kind: 'org', name: 'Acme' });
    expect(bookGroup({ kind: 'team', name: 'x' })).toBeNull();
    expect(bookGroup(null)).toBeNull();
  });
});

describe('SPEC-ENTERPRISE §5.5 access payload', () => {
  it('the server level wins over role/can_edit; comment maps to comments; mirror stays first', () => {
    expect(accessLevel({ role: 'Viewer', can_edit: false, level: 'edit' })).toBe('edit');
    expect(accessLevel({ role: 'Editor', level: 'comment' })).toBe('comments');
    expect(accessLevel({ role: 'Editor', level: 'read' })).toBe('read');
    expect(accessLevel({ mirror: true, level: 'admin' })).toBe('mirror');
    expect(accessLevel({ role: 'Admin', level: 'nonsense' })).toBe('admin');
  });

  it('kind + group object name the Início group; standard and unknown are none', () => {
    expect(bookGroup({ id: 'g', slug: 'eng', name: 'Engenharia' }, 'group')).toEqual({ kind: 'group', name: 'Engenharia' });
    expect(bookGroup({ slug: 'eng' }, 'group')).toEqual({ kind: 'group', name: 'eng' });
    expect(bookGroup(null, 'group')).toBeNull(); // a group the caller may not name
    expect(bookGroup(undefined, 'org')).toEqual({ kind: 'org', name: '' });
    expect(bookGroup(undefined, 'personal')).toEqual({ kind: 'personal', name: '' });
    expect(bookGroup(undefined, 'standard')).toBeNull();
  });

  it('via words and the read-only book ceiling', () => {
    const L = { owner: 'dono', direct: 'direto', org: 'via organização', group: 'via grupo {group}', groupOwner: 'dono do grupo {group}' };
    expect(viaText(['direct', 'group:engenharia', 'group-owner:ops', 'org', 'owner', 'weird', 'group:'], L)).toBe(
      'direto · via grupo engenharia · dono do grupo ops · via organização · dono',
    );
    expect(viaText(undefined, L)).toBe('');
    expect(readOnlyBook(['read_only_book'])).toBe(true);
    expect(readOnlyBook(['archived'])).toBe(false);
  });
});

describe('vault.access feed event carries the access object (§5.5)', () => {
  it('parses it when present, ignores junk', async () => {
    const { parseFeedEvent } = await import('./feed.ts');
    const a = { level: 'read', read_only: true, via: ['group:eng'], ceilings: ['read_only_book'] };
    expect(parseFeedEvent('vault.access', JSON.stringify({ vault_id: 'v', can_edit: false, access: a }))).toMatchObject({ access: a });
    expect(parseFeedEvent('vault.access', JSON.stringify({ vault_id: 'v', access: 'x' }))).not.toHaveProperty('access');
    expect(parseFeedEvent('vault.access', JSON.stringify({ vault_id: 'v' }))).not.toHaveProperty('access');
  });
});
