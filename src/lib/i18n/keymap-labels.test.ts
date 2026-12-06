// The keymap label map mirrors spec/vectors/keymap/bindings.json: the pt-BR
// labels are the vectors' labels verbatim, every command id has an English
// label. Skips without the spec submodule.
import { describe, it, expect, afterEach } from 'vitest';
import { messages, commandLabel } from './catalog/commands.ts';
import { setLocale } from './core.svelte.ts';

const fromSubmodule = import.meta.glob('/spec/vectors/keymap/bindings.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/vectors/keymap/bindings.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const doc = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as { commands: { id: string; label: string }[] } | undefined;

afterEach(async () => {
  await setLocale('pt-BR');
});

describe('keymap command labels', () => {
  it.skipIf(!doc)('pt-BR labels are the spec vectors verbatim', () => {
    // `admin.*` commands belong to the admin panel (web-client/admin has its own catalog).
    const want = Object.fromEntries(doc!.commands.filter((c) => !c.id.startsWith('admin.')).map((c) => [c.id, c.label]));
    expect(messages).toEqual(want);
  });
  it('translates at display time', async () => {
    expect(commandLabel('file.create')).toBe('nova nota');
    await setLocale('en');
    expect(commandLabel('file.create')).toBe('new note');
    expect(commandLabel('no.such.command')).toBe('no.such.command');
  });
});
