// The fixed server's build check (LUMI-365): off by default, and a broken
// pair stops the build with a message that says what to change.

import { describe, expect, it } from 'vitest';
import { DEFAULT_URL, serverConfig, serverDefine } from './server-config.ts';

const build = (locked?: string, url?: string) => serverConfig({ VITE_LUMI_SERVER_LOCKED: locked, VITE_LUMI_SERVER_URL: url });

describe('off (the default)', () => {
  it('unset or "false" changes nothing, whatever the URL holds', () => {
    for (const flag of [undefined, 'false']) {
      for (const url of [undefined, '', DEFAULT_URL, 'https://lumi.example.com', 'not a url']) {
        expect(build(flag, url)).toEqual({ locked: false, url: null });
      }
    }
    // The URL is left to Vite, as before.
    expect(serverDefine({ locked: false, url: null })).toEqual({ 'import.meta.env.VITE_LUMI_SERVER_LOCKED': '"false"' });
  });
});

describe('on', () => {
  it('ships the canonical URL', () => {
    const c = build('true', ' HTTPS://Lumi.Example.com:443/ ');
    expect(c).toEqual({ locked: true, url: 'https://lumi.example.com' });
    expect(serverDefine(c)).toEqual({
      'import.meta.env.VITE_LUMI_SERVER_LOCKED': '"true"',
      'import.meta.env.VITE_LUMI_SERVER_URL': '"https://lumi.example.com"',
    });
    expect(build('true', 'http://192.168.0.10:8080/lumi/').url).toBe('http://192.168.0.10:8080/lumi');
  });

  it.each([
    [undefined, /is missing/],
    ['', /is missing/],
    ['  ', /is missing/],
    ['https://', /"https:\/\/".*not a valid URL/],
    ['ftp://lumi.example.com', /must be http\(s\)/],
    ['https://ana:pw@lumi.example.com', /must not carry a user/],
    ['http://lumi.example.com', /use https:\/\//],
    [DEFAULT_URL, /still the default/],
    ['HTTP://LOCALHOST:8080/', /still the default/],
    ['https://localhost', /only answers on the machine/],
    ['http://127.0.0.1:8080', /only answers on the machine/],
    ['http://127.1', /only answers on the machine/],
    ['http://[::1]:8080', /only answers on the machine/],
    ['https://lumi.localhost', /only answers on the machine/],
    ['https://lumi.example.com/?token=x', /query/],
    ['https://lumi.example.com/#/b/x', /hash/],
  ])('refuses %j and names the variable', (url, why) => {
    expect(() => build('true', url)).toThrow(why);
    expect(() => build('true', url)).toThrow(/VITE_LUMI_SERVER_URL/);
  });
});

it.each(['', 'TRUE', 'yes', '1', ' true'])('any other value (%j) stops the build', (flag) => {
  expect(() => build(flag, 'https://lumi.example.com')).toThrow(/VITE_LUMI_SERVER_LOCKED must be "true" or "false"/);
});
