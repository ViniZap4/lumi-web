// The Integrations form's pre-checks mirror the server's (SPEC-EVENTS §3,
// webhooks.NormalizePrefix), and the refusal mapping.
import { describe, it, expect } from 'vitest';
import { normalizePrefix, urlProblem } from './api.ts';
import { actionMessage, blockedOf } from './integrations.svelte.ts';
import { ApiError } from '../types.ts';

describe('webhook form checks', () => {
  it('urlProblem: https only, no userinfo, no fragment, ≤ 2048 bytes', () => {
    expect(urlProblem('')).toBe('empty');
    expect(urlProblem('http://a.example/x')).toBe('https');
    expect(urlProblem('https://u:p@a.example/x')).toBe('shape');
    expect(urlProblem('https://a.example/x#frag')).toBe('shape');
    expect(urlProblem('https://a.example/' + 'x'.repeat(2048))).toBe('shape');
    expect(urlProblem('not a url')).toBe('shape');
    expect(urlProblem(' https://a.example/hooks?t=1 ')).toBeNull();
  });

  it('normalizePrefix matches the server', () => {
    expect(normalizePrefix('')).toBe('');
    expect(normalizePrefix('/Projetos')).toBe('Projetos/');
    expect(normalizePrefix('a/b/')).toBe('a/b/');
    expect(normalizePrefix('a/../b')).toBeNull();
    expect(normalizePrefix('a//b')).toBeNull();
    expect(normalizePrefix('.lumi')).toBeNull();
    expect(normalizePrefix('a\\b')).toBeNull();
  });
});

describe('webhook refusals', () => {
  const err = (status: number, error: string) => new ApiError(status, { error });
  it('a list refusal is a state, never a raw code', () => {
    expect(blockedOf(err(404, 'not_found'))).toBe('off');
    expect(blockedOf(err(403, 'mirror_read_only'))).toBe('mirror');
    expect(blockedOf(err(403, 'agent_forbidden'))).toBe('agent');
    expect(blockedOf(err(403, 'personal_book'))).toBe('personal');
    expect(blockedOf(err(403, 'forbidden'))).toBe('forbidden');
    expect(blockedOf(err(500, 'internal'))).toBe('error');
    expect(blockedOf(new Error('x'))).toBe('error');
  });

  it('no LUMI_SECRET_KEY reads the same for 409 and 503', () => {
    expect(actionMessage(err(409, 'secret_key_missing'))).toContain('LUMI_SECRET_KEY');
    expect(actionMessage(err(503, 'unavailable'))).toContain('LUMI_SECRET_KEY');
    expect(actionMessage(err(422, 'invalid_types'))).toContain('invalid_types');
  });
});
