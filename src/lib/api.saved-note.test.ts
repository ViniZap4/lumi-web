// A saved note goes straight into the note list: a 2xx without id or path (a
// proxy's page, an empty object) is an error, never a broken list.

import { describe, expect, it } from 'vitest';
import { createClient } from './api.ts';

const client = (body: string, type = 'application/json') => {
  const c = createClient('https://a.example', () => 'tk');
  (c as unknown as { ctx: { fetch: typeof fetch } }).ctx.fetch = async () => new Response(body, { status: 200, headers: { 'content-type': type } });
  return c;
};

describe.each([['{}', 'application/json'], ['{"id":"n"}', 'application/json'], ['<html></html>', 'text/html']])('%s', (body, type) => {
  it('create and update refuse it', async () => {
    await expect(client(body, type).createNote('v', { title: 't' })).rejects.toMatchObject({ code: 'invalid_json' });
    await expect(client(body, type).updateNote('v', 'n', { title: 't' })).rejects.toMatchObject({ code: 'invalid_json' });
  });
});

it('a real answer passes through', async () => {
  await expect(client('{"id":"n","path":"n.md","title":"t"}').createNote('v', { title: 't' })).resolves.toMatchObject({ id: 'n', path: 'n.md' });
});
