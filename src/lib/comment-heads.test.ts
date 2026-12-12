// The conversation line's header-only read agrees with the planner's
// parseComments on every comment vector (and on a few local notes).
import { describe, expect, it } from 'vitest';
import { convThreads } from './comment-heads.ts';
import { parseComments } from './ops/comments.ts';

type V = { parse?: { name: string; text: string }[] };
const sub = import.meta.glob('/spec/vectors/quadro/comments.json', { eager: true, import: 'default' }) as Record<string, V>;
const umb = import.meta.glob('../../../spec/vectors/quadro/comments.json', { eager: true, import: 'default' }) as Record<string, V>;
const texts = (Object.values(sub)[0] ?? Object.values(umb)[0])?.parse?.map((c) => [c.name, c.text] as const) ?? [];

const LOCAL = [
  ['a thread with a reply, resolved by its root', '## Comentários\n\n> [!comment]- @ana · 2026-12-10 10:00 ^c1\n> oi\n\n> [!comment] @bia (agente) · 2026-12-10 11:00 · re ^c1 ^c2\n> ok\n'],
  ['a fenced callout is code; a bad date is malformed', '```\n> [!comment] @ana · 2026-12-10 10:00 ^c1\n```\n> [!comment] @ana · 2026-02-30 10:00 ^c2\n> x\n\n> [!comment] @ana · 2026-12-10 10:00 ^c3\n'],
] as const;

function viaPlanner(text: string) {
  const { comments, threads } = parseComments(text);
  const by = new Map(comments.filter((c) => !c.malformed).map((c) => [c.id!, c]));
  return threads.map((t) => ({
    root: t.root,
    resolved: t.resolved,
    comments: [...(by.has(t.root) ? [t.root] : []), ...t.replies].map((id) => ({ id, author: by.get(id)!.author!, agent: by.get(id)!.agent, at: by.get(id)!.at! })),
  }));
}

describe('convThreads = parseComments threads', () => {
  it.each([...texts, ...LOCAL])('%s', (_n, text) => {
    expect(convThreads(text)).toEqual(viaPlanner(text));
  });
});
