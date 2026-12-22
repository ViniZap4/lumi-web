// @vitest-environment jsdom
//
// LUMI-363 review (H1, M2): the editor lets go of a session that ended
// under it (session.ended wiped the account, the sign-in expired, "Trocar
// servidor") and joins again only when the book's account may.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { accounts } from '../../lib/accounts.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import type { Book } from '../../lib/books-model.ts';
import { editorPool } from '../../lib/editor-boot.ts';
import { scopeKey } from '../../lib/offline-store.ts';
import type { EditorSession } from '../../lib/editor-session.svelte.ts';
import { EditingController } from './edit.svelte.ts';
import type { Workspace } from './workspace.svelte.ts';
// Loaded when a book goes: here before the test ends.
import '../../lib/forget-book.ts';

const A = 'https://a.example';
const meta = (username: string) => ({ server_url: A, username, user_id: 'u-' + username, display_name: username, added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false });
const book: Book = { id: 'casa', name: 'casa', kind: 'bound', server_url: A, account: 'ana', vault_id: 'v1', sort: 10, added_at: '', last_opened_at: null };

class Live {
  vaultID = 'v1';
  noteID = 'n1';
  isDestroyed = false;
  editable = true;
  lineageConflict = null;
  rejoin = $state(false);
  ytext = { toString: () => 'text' };
  constructor(readonly scope: string) {}
  destroy(): void {
    this.isDestroyed = true;
  }
}

let ed: EditingController;
let enter: ReturnType<typeof vi.spyOn>;
let stop: () => void;
let s: Live;

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no network'); }));
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  await accounts.add(meta('ana'), 't');
  await accounts.add(meta('eva'), 't');
  books.list = [book];
  ed = new EditingController({} as Workspace);
  enter = vi.spyOn(ed, 'enter').mockResolvedValue();
  s = new Live(scopeKey(A, 'u-ana'));
  ed.session = editorPool.adopt(s as unknown as EditorSession);
  stop = $effect.root(() => ed.install());
  flushSync();
});
afterEach(() => {
  stop();
  editorPool.clear();
  books.clear();
  vi.unstubAllGlobals();
});

it('stays while nothing changed, a refreshed book list included', () => {
  books.list = [{ ...book, last_opened_at: '2026-12-01' }];
  flushSync();
  expect(ed.session).not.toBeNull();
  expect(enter).not.toHaveBeenCalled();
});

it('the sign-in ended: the session goes, nothing joins until the account is back', () => {
  accounts.markNeedsLogin(`${A}#ana`);
  flushSync();
  expect(ed.session).toBeNull();
  expect(s.isDestroyed).toBe(true);
  expect(enter).not.toHaveBeenCalled();
});

it('the account was wiped and signed in again: a new session', () => {
  s.rejoin = true;
  flushSync();
  expect(ed.session).toBeNull();
  expect(enter).toHaveBeenCalledOnce();
});

it('"Trocar servidor": the note joins again as the other account', () => {
  books.switchServer('casa', { server_url: A, account: 'eva', federation_role: null });
  flushSync();
  expect(ed.session).toBeNull();
  expect(enter).toHaveBeenCalledOnce();
});
