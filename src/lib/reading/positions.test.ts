import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { PositionStore, localKey } from './positions.ts';
import { scopeKey } from '../offline-store.ts';

const pos = (offset: number) => ({ anchor: { path: [1], hash: 'abcd0123', offset }, mode: 'paced', wpm: 250, at: 1 });
const k = (origin: string, user: string, vault: string, note: string) => ({ origin, userID: user, vaultID: vault, noteID: note });

describe('reading positions (SPEC-LEITURA §5)', () => {
  let store: PositionStore;
  afterEach(async () => store.close());

  it('round-trips per note and keeps accounts apart', async () => {
    store = new PositionStore(new IDBFactory());
    await store.save(k('https://a', 'u1', 'v', 'n'), pos(7));
    await store.save(k('https://a', 'u2', 'v', 'n'), pos(9));
    expect((await store.load(k('https://a', 'u1', 'v', 'n')))?.anchor.offset).toBe(7);
    expect((await store.load(k('https://a', 'u2', 'v', 'n')))?.anchor.offset).toBe(9);
    expect(await store.load(k('https://a', 'u1', 'v', 'other'))).toBeNull();
  });

  it('holds ids and offsets, never note text', async () => {
    store = new PositionStore(new IDBFactory());
    await store.save(k('https://a', 'u1', 'v', 'n'), pos(3));
    const got = await store.load(k('https://a', 'u1', 'v', 'n'));
    expect(Object.keys(got!).sort()).toEqual(['anchor', 'at', 'mode', 'wpm']);
    expect(Object.keys(got!.anchor).sort()).toEqual(['hash', 'offset', 'path']);
  });

  it('wipes an account, a book, and orphans (LGPD)', async () => {
    store = new PositionStore(new IDBFactory());
    await store.save(k('https://a', 'u1', 'v1', 'n'), pos(1));
    await store.save(k('https://a', 'u1', 'v2', 'n'), pos(2));
    await store.save(k('https://a', 'u2', 'v1', 'n'), pos(3));
    await store.save(localKey('lv', 'n'), pos(4));
    await store.wipeVault(scopeKey('https://a', 'u1'), 'v1');
    expect(await store.load(k('https://a', 'u1', 'v1', 'n'))).toBeNull();
    expect(await store.load(k('https://a', 'u1', 'v2', 'n'))).not.toBeNull();
    await store.sweepOrphans(new Set([scopeKey('https://a', 'u1')]));
    expect(await store.load(k('https://a', 'u2', 'v1', 'n'))).toBeNull();
    expect(await store.load(localKey('lv', 'n'))).not.toBeNull(); // the local scope stays
    await store.wipeScope(scopeKey('https://a', 'u1'));
    expect(await store.load(k('https://a', 'u1', 'v2', 'n'))).toBeNull();
    await store.clearAll();
    expect(await store.load(localKey('lv', 'n'))).toBeNull();
  });

  it('degrades without IndexedDB', async () => {
    store = new PositionStore(null);
    await store.save(localKey('v', 'n'), pos(1));
    expect(await store.load(localKey('v', 'n'))).toBeNull();
  });
});
