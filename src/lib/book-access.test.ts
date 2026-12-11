import { describe, expect, it } from 'vitest';
import { accessLevel, bookGroup, rowWord, sealed } from './book-access.ts';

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
