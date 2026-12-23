// The book settings' controller and formatting helpers (moved
// out of the page); the page's DOM is covered by
// federation-panel.svelte.test.ts.

import { describe, it, expect } from 'vitest';
import { ApiError, type FederationInvite, type Invite, type RemoteMember } from '../../lib/types.ts';
import { VaultSettingsController } from './settings.svelte.ts';
import {
  capsLabels, capsSummary, copyErrorText, fedErrorText, fedInviteStateLabel, fmtDate, fmtMoment, inviteStateLabel, isInviteActive,
  memberErrorText, transferErrorText, defaultExpiresAtInputValue,
} from './format.ts';

const future = new Date(Date.now() + 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();
const invite = (o: Partial<Invite>): Invite => ({ token: 't', url: 'u', role_id: 'r', max_uses: 1, use_count: 0, expires_at: future, revoked_at: null, ...o }) as Invite;

describe('format helpers', () => {
  it('invite state: revoked, exhausted, expired, active', () => {
    expect(inviteStateLabel(invite({ revoked_at: past }))).toBe('revoked');
    expect(inviteStateLabel(invite({ use_count: 1 }))).toBe('exhausted');
    expect(inviteStateLabel(invite({ expires_at: past }))).toBe('expired');
    expect(inviteStateLabel(invite({}))).toBe('active');
    expect(isInviteActive(invite({}))).toBe(true);
    expect(isInviteActive(invite({ use_count: 1 }))).toBe(false);
  });

  it('federation invite state', () => {
    const fi = (o: Partial<FederationInvite>) => ({ revoked: false, used: false, expires_at: future, ...o }) as FederationInvite;
    expect(fedInviteStateLabel(fi({ revoked: true }))).toBe('revoked');
    expect(fedInviteStateLabel(fi({ used: true }))).toBe('used');
    expect(fedInviteStateLabel(fi({ expires_at: past }))).toBe('expired');
    expect(fedInviteStateLabel(fi({}))).toBe('active');
  });

  it('error text is friendly for the known codes', () => {
    expect(memberErrorText(new ApiError(409, { error: 'owner_protected' }))).toMatch(/Transfira a propriedade antes/);
    expect(transferErrorText(new ApiError(403, { error: 'forbidden' }))).toBe('Só o dono do livro pode transferir a propriedade.');
    expect(transferErrorText(new ApiError(409, { error: 'org_mismatch', detail: '2 grants or folder rows name groups' }))).toMatch(/de outra organização: tire-os antes/);
    expect(memberErrorText(new ApiError(422, { error: 'trust_required' }))).toMatch(/confiança ativa/);
    expect(memberErrorText(new ApiError(409, { error: 'id_retired' }))).toMatch(/cópia antiga/);
    expect(copyErrorText(new ApiError(404, { error: 'recipient_not_found' }), 'bo')).toBe('Nenhum usuário “@bo” neste servidor.');
    expect(fedErrorText(new ApiError(409, { error: 'conflict' }))).toBe('Esse vínculo de federação já foi revogado.');
    expect(fedErrorText(new Error('net'))).toBe('net');
  });

  it('dates, caps and the default expiry', () => {
    // In words and in the person's own time, never ISO.
    expect(fmtDate('2026-11-26T10:20:30')).toBe('26 de nov. de 2026');
    expect(fmtMoment('2026-11-26T10:20:30')).toMatch(/^26 de nov\. de 2026,? 10:20$/);
    expect(fmtDate('nonsense')).toBe('—');
    expect(fmtDate(null)).toBe('—');
    expect(capsSummary([])).toBe('nenhuma permissão');
    expect(capsSummary(['*'])).toBe('todas as permissões');
    expect(capsSummary(['note.read'])).toBe('Ler notas'); // never the code
    expect(capsLabels(['note.read', 'note.*'])).toEqual(['Ler notas', 'Criar notas', 'Editar notas', 'Apagar notas', 'Mover notas']);
    expect(capsLabels(['new.thing'])).toEqual(['new.thing']);
    expect(capsSummary(['a', 'b'])).toBe('2 permissões');
    expect(defaultExpiresAtInputValue()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
});

describe('VaultSettingsController.dismiss (Esc)', () => {
  it('closes the topmost layer first, then reports nothing open', () => {
    const s = new VaultSettingsController();
    const m = { user_id: 'u2', username: 'bo' } as RemoteMember;
    s.pendingRemove = m;
    s.pendingTransfer = m;
    s.roleEditorOpen = true;
    s.createOpen = true;
    s.fedInviteOpen = true;
    const order: string[] = [];
    while (s.dismiss()) {
      order.push(
        s.pendingRemove ? 'x' : s.pendingTransfer ? 'remove' : s.roleEditorOpen ? 'transfer' : s.createOpen ? 'role' : s.fedInviteOpen ? 'create' : 'fed',
      );
    }
    expect(order).toEqual(['remove', 'transfer', 'role', 'create', 'fed']);
    expect(s.dismiss()).toBe(false);
  });

  it('closing the role editor clears its error', () => {
    const s = new VaultSettingsController();
    s.openCreateRole();
    s.roleEditorError = 'bad';
    expect(s.dismiss()).toBe(true);
    expect(s.roleEditorOpen).toBe(false);
    expect(s.roleEditorError).toBeNull();
  });

  it('toggleCap replaces the set (reactive) and round-trips', () => {
    const s = new VaultSettingsController();
    const before = s.roleEditorCaps;
    s.toggleCap('note.read');
    expect(s.roleEditorCaps).not.toBe(before);
    expect([...s.roleEditorCaps]).toEqual(['note.read']);
    s.toggleCap('note.read');
    expect(s.roleEditorCaps.size).toBe(0);
  });
});
