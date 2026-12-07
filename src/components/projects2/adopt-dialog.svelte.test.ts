// @vitest-environment jsdom
//
// "Transformar em issue" (SPEC-PROJECTS-V2 §7.1): the dialog previews the
// executor's `replaced` fields (a dry run) before anything is written, and
// an issue goes back to a note only after a confirm.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const h = vi.hoisted(() => ({
  fm: { current: {} as Record<string, unknown> },
  preview: vi.fn(),
  adopt: vi.fn(),
  release: vi.fn(),
}));

vi.mock('../../lib/projects2/p2book.ts', () => ({ loadBookModel: async () => ({ model: 2 }) }));
vi.mock('../../lib/projects2/p2api.ts', () => ({
  readProjects: async () => [{ path: 'Projetos/Web.md', title: 'Web', status: 'active' }],
  P2Error: class extends Error {
    constructor(readonly code: string, m: string) {
      super(m);
    }
  },
}));
vi.mock('../../lib/projects2/p21ops.ts', () => ({ previewAdopt: h.preview, adoptNote: h.adopt, releaseIssue: h.release }));
vi.mock('../../lib/note-content.ts', () => ({ loadNote: async () => ({ content: { frontmatter: h.fm.current } }) }));
vi.mock('../../lib/books.svelte.ts', () => ({ books: { isReadOnly: () => false } }));
vi.mock('../../lib/notes.svelte.ts', () => ({ notes: { list: [{ id: 'n1', path: 'Notas/Ideia.md' }] } }));

import AdoptDialog from './AdoptDialog.svelte';
import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';

let cmp: Record<string, unknown> | null = null;
const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
};

beforeEach(() => {
  h.fm.current = {};
  h.preview.mockReset().mockResolvedValue({ path: 'Notas/Ideia.md', key: 'LUMI-1', replaced: { status: 'draft' } });
  h.adopt.mockReset().mockResolvedValue({ path: 'Notas/Ideia.md', key: 'LUMI-1' });
  h.release.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
  adoptHost.close();
});

function open(req: Parameters<typeof adoptHost.open>[0]) {
  adoptHost.open(req);
  cmp = mount(AdoptDialog, { target: document.body, props: { req } });
}

describe('AdoptDialog', () => {
  it('shows the replaced fields from the dry run, then adopts on confirm', async () => {
    open({ vaultID: 'v', notePath: 'Notas/Ideia.md', noteID: 'n1', mode: 'adopt' });
    await settle();
    expect(h.preview).toHaveBeenCalledWith('v', { note: 'Notas/Ideia.md', project: 'Projetos/Web.md', relocate: false });
    expect(document.querySelector('[data-testid=adopt-preview]')?.textContent).toContain('status');
    expect(h.adopt).not.toHaveBeenCalled();
    (document.querySelector('[data-testid=adopt-confirm]') as HTMLButtonElement).click();
    await settle();
    expect(h.adopt).toHaveBeenCalledWith('v', { note: 'Notas/Ideia.md', project: 'Projetos/Web.md', relocate: false });
    expect(adoptHost.req).toBeNull();
  });

  it('an issue asks before going back to a note', async () => {
    h.fm.current = { lumi: 'issue', key: 'LUMI-7' };
    open({ vaultID: 'v', notePath: 'Issues/LUMI-7 x.md', noteID: 'n1' });
    await settle();
    expect(document.querySelector('[data-testid=release-confirm]')).not.toBeNull();
    expect(h.release).not.toHaveBeenCalled();
    (document.querySelector('[data-testid=release-confirm]') as HTMLButtonElement).click();
    await settle();
    expect(h.release).toHaveBeenCalledWith('v', 'LUMI-7', { orphan: false });
  });
});
