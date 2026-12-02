// @vitest-environment jsdom
//
// The confirmation dialog (SPEC-AI §6.3/§6.4): shows token, book, notes,
// ops, reasons and the countdown; never takes focus; Enter never
// approves; Esc tucks it away without denying; Recusar denies; queued
// requests show "1 de N".

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import AIConfirmDialog from './AIConfirmDialog.svelte';
import { aiInbox } from '../../lib/ai/inbox.svelte.ts';

const NOW = Date.now();
const ev = (id: string, extra: Record<string, unknown> = {}) => ({
  type: 'ai.confirm' as const, confirmation_id: id, vault_id: 'v1', token_name: 'Claude Code no Mac', runtime: 'mcp',
  ops: ['task.delete', 'card.delete'], notes: ['n1'], reasons: ['destructive', 'tainted'], adds_remote_urls: true,
  expires_at: new Date(NOW + 95_000).toISOString(), ...extra,
});

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
let decide: ReturnType<typeof vi.spyOn>;
const q = (id: string) => target.querySelector<HTMLElement>(`[data-testid="${id}"]`);

async function render(): Promise<void> {
  cmp = mount(AIConfirmDialog, { target, props: { now: () => NOW } });
  await tick();
  flushSync();
}

beforeEach(() => {
  aiInbox.clear();
  decide = vi.spyOn(aiInbox, 'decide').mockResolvedValue(true);
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  decide.mockRestore();
});

describe('AIConfirmDialog', () => {
  it('renders nothing with an empty queue', async () => {
    await render();
    expect(q('ai-confirm')).toBeNull();
  });

  it('shows the request: token, notes, ops, reasons, countdown and the queue size', async () => {
    aiInbox.onFeed('acct', ev('c1'));
    aiInbox.onFeed('acct', ev('c2'));
    await render();
    const card = q('ai-confirm')!;
    expect(card.getAttribute('role')).toBe('alertdialog');
    expect(card.textContent).toContain('Claude Code no Mac');
    expect(card.textContent).toContain('Claude Code (lumi mcp)');
    expect(card.textContent).toContain('task.delete');
    expect(card.textContent).toContain('Destrutiva');
    expect(card.textContent).toContain('conteúdo compartilhado ou externo');
    expect(card.textContent).toContain('URLs remotas');
    expect(card.textContent).toContain('expira em 1:35');
    expect(q('ai-confirm-count')!.textContent).toBe('1 de 2');
  });

  it('never steals focus', async () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    aiInbox.onFeed('acct', ev('c1'));
    await render();
    expect(document.activeElement).toBe(input);
    input.remove();
  });

  it('approves only on an explicit click; Enter on the button is refused', async () => {
    aiInbox.onFeed('acct', ev('c1'));
    await render();
    const approve = q('ai-approve') as HTMLButtonElement;
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    approve.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(decide).not.toHaveBeenCalled();
    approve.click();
    expect(decide).toHaveBeenCalledWith('c1', true);
  });

  it('Recusar denies', async () => {
    aiInbox.onFeed('acct', ev('c1'));
    await render();
    (q('ai-deny') as HTMLButtonElement).click();
    expect(decide).toHaveBeenCalledWith('c1', false);
  });

  it('Esc tucks the request into a pill without denying; the pill reopens it', async () => {
    aiInbox.onFeed('acct', ev('c1'));
    await render();
    q('ai-confirm')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    flushSync();
    expect(decide).not.toHaveBeenCalled();
    expect(q('ai-confirm')).toBeNull();
    const pill = q('ai-confirm-pill') as HTMLButtonElement;
    expect(pill.textContent).toContain('A IA pede sua aprovação');
    pill.click();
    flushSync();
    expect(q('ai-confirm')).not.toBeNull();
  });
});
