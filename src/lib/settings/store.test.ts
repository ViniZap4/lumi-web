import { describe, expect, it } from 'vitest';
import { getSetting, loadFile, resolveSetting, setSetting, syncFromLegacy, SETTINGS_KEY, type KV } from './store.ts';

function mem(init: Record<string, string> = {}): KV & { m: Map<string, string> } {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

describe('settings store over lumi.v2.settings', () => {
  it('migrates the legacy keys and leaves them untouched', () => {
    const kv = mem({
      'lumi.v2.editor': JSON.stringify({ vim: false, openIn: 'editing', tabSize: 2 }),
      'lumi.v2.theme': JSON.stringify({ mode: 'dark', darkName: 'nord', lightName: 'tokyo-day' }),
      'lumi.v2.zen': '1',
      'lumi.v2.token': 'secret',
    });
    const f = syncFromLegacy(kv);
    expect(f.settings['editor.vim']).toBe(false);
    expect(f.settings['general.open-in']).toBe('source');
    expect(f.settings['appearance.theme-dark']).toBe('nord');
    expect(f.settings['appearance.zen']).toBe(true);
    expect(JSON.stringify(f)).not.toContain('secret');
    expect(kv.m.get('lumi.v2.editor')).toContain('"vim":false');
    expect(JSON.parse(kv.m.get(SETTINGS_KEY)!).settings['editor.vim']).toBe(false);
  });

  it('follows legacy changes, including a removed zen key, and keeps unrelated ids', () => {
    const kv = mem({ 'lumi.v2.zen': '1', 'lumi.v2.editor': '{"vim":false}' });
    syncFromLegacy(kv);
    expect(setSetting('general.mouse', false, kv)).toBe(true);
    kv.m.delete('lumi.v2.zen');
    kv.m.set('lumi.v2.editor', '{"vim":true}');
    const f = syncFromLegacy(kv);
    expect(f.settings['appearance.zen']).toBeUndefined();
    expect(f.settings['editor.vim']).toBe(true);
    expect(f.settings['general.mouse']).toBe(false);
  });

  it('rejects invalid writes and unknown ids; reads default', () => {
    const kv = mem();
    expect(setSetting('editor.vim', 'yes', kv)).toBe(false);
    expect(setSetting('nope.nope', true, kv)).toBe(false);
    expect(getSetting('editor.vim', kv)).toBe(true);
    expect(resolveSetting('editor.vim', {}, kv)?.source).toBe('default');
    expect(loadFile(mem({ [SETTINGS_KEY]: '{oops' })).settings).toEqual({});
  });
});
