import { afterEach, describe, expect, it } from 'vitest';
import { endLinkDrag, isLumiDrag, linkDragURL, liveLinkDrag, readLinkDrag, writeLinkDrag, LINK_MIME } from './link-drag.ts';

class DT {
  data = new Map<string, string>();
  effectAllowed = 'none';
  get types(): string[] {
    return [...this.data.keys()];
  }
  setData(k: string, v: string): void {
    this.data.set(k, v);
  }
  getData(k: string): string {
    return this.data.get(k) ?? '';
  }
}
const base = { origin: 'https://lumi.example', pathname: '/' };

afterEach(() => endLinkDrag());

describe('link drag payload', () => {
  it('writes the lumi type, the deep link as uri-list and plain text', () => {
    const dt = new DT();
    writeLinkDrag(dt as unknown as DataTransfer, { vault: 'v 1', note: 'n/1', path: 'a/b.md' }, 'L2', base);
    expect(JSON.parse(dt.getData(LINK_MIME))).toEqual({ vault: 'v 1', path: 'a/b.md', note: 'n/1' });
    expect(dt.getData('text/uri-list')).toBe('https://lumi.example/#/b/v%201/n/n%2F1');
    expect(dt.getData('text/plain')).toBe(dt.getData('text/uri-list'));
    expect(liveLinkDrag()).toEqual({ p: { vault: 'v 1', note: 'n/1', path: 'a/b.md' }, leaf: 'L2' });
    endLinkDrag();
    expect(liveLinkDrag()).toBeNull();
  });
  it('round-trips and rejects malformed payloads', () => {
    const dt = new DT();
    writeLinkDrag(dt as unknown as DataTransfer, { vault: 'v', path: 'p.md' }, null, base);
    expect(readLinkDrag(dt)).toEqual({ vault: 'v', path: 'p.md' });
    expect(dt.getData('text/uri-list')).toBe('https://lumi.example/#/b/v/p/p.md');
    const bad = new DT();
    for (const raw of ['{', '{"vault":"v"}', '{"vault":"v","path":5}', '{"vault":"v","path":"a\\u0000"}', 'null']) {
      bad.setData(LINK_MIME, raw);
      expect(readLinkDrag(bad)).toBeNull();
    }
    expect(readLinkDrag(null)).toBeNull();
  });
  it('recognises lumi drags by type only (dragover is protected)', () => {
    expect(isLumiDrag([LINK_MIME])).toBe(true);
    expect(isLumiDrag(['text/x-lumi-key'])).toBe(true);
    expect(isLumiDrag(['text/uri-list', 'text/plain'])).toBe(false);
    expect(isLumiDrag(null)).toBe(false);
  });
  it('the deep link points at the note', () => {
    expect(linkDragURL({ vault: 'b', path: 'x.md', note: 'x' }, { origin: 'http://h', pathname: '/app/' })).toBe('http://h/app/#/b/b/n/x');
  });
});
