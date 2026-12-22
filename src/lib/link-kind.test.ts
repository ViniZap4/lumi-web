// @vitest-environment jsdom
// Internal link kind icons in rendered HTML (SPEC-CORES-TIPOS §8): the DOM
// pass over lib/markdown.ts output, the kind index, settings and perf.
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown.ts';
import { decide, decorateLinks, resolveLink } from './link-kind.ts';
import { kinds } from './kind-index.svelte.ts';
import { cpuMs } from '../test/cpu.ts';
import type { NoteSummary } from './types.ts';

const V = 'vault-lk';
const note = (path: string): NoteSummary => ({ id: path, vault_id: V, path, title: path.split('/').pop()!.replace(/\.md$/, ''), created_at: '', updated_at: '' });
const NOTES = [note('Notas/Ideia.md'), note('Notas/Outra.md'), note('Issues/LUMI-12 Bug.md'), note('Projetos/Web.md'), note('Modelos/Reunião.md'), note('Mapas/Arq.canvas')];
kinds.learn(V, 'Issues/LUMI-12 Bug.md', { lumi: 'issue', type: 'bug' });
kinds.learn(V, 'Projetos/Web.md', { lumi: 'project' });
const ON = { linkKindIcons: true, kindTones: true };

function render(md: string, settings = ON): HTMLElement {
  const root = document.createElement('div');
  root.className = 'md-body';
  root.innerHTML = renderMarkdown(md);
  document.body.appendChild(root);
  decorateLinks(root, { vaultID: V, notes: NOTES, fromPath: 'Notas/Ideia.md', settings });
  return root;
}

describe('link kind icons (DOM pass)', () => {
  it('puts the target kind icon before internal links, toned', () => {
    const r = render('[[Outra]] [bug](../Issues/LUMI-12%20Bug.md) [[Web]] [[Reunião]] [[Arq.canvas]]');
    const icons = [...r.querySelectorAll('a svg.lk-ic')].map((s) => [s.getAttribute('data-icon'), (s as SVGElement).style.color]);
    expect(icons).toEqual([
      ['note', ''],
      ['issue.bug', 'var(--color-error)'],
      ['project', 'var(--color-primary)'],
      ['note.template', 'var(--ink-3)'],
      ['canvas', 'var(--color-secondary)'],
    ]);
    const svg = r.querySelector('a svg.lk-ic')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBeTruthy();
  });
  it('external, anchors, self links and code get none; unresolved gets the unresolved style', () => {
    const r = render('[x](https://example.org) [h](#t) [[#Título]] [[Ideia]] `[[Outra]]` [[Nada]] [n](nada.md)');
    expect(r.querySelectorAll('svg.lk-ic')).toHaveLength(2);
    const un = [...r.querySelectorAll('a.md-link-unresolved')];
    expect(un).toHaveLength(2);
    expect(un.every((a) => a.querySelector('svg.lk-ic')?.getAttribute('data-icon') === 'link.note')).toBe(true);
  });
  it('is idempotent and follows the settings', () => {
    const r = render('[[Outra]] [[LUMI-12 Bug]]');
    decorateLinks(r, { vaultID: V, notes: NOTES, fromPath: 'Notas/Ideia.md', settings: ON });
    expect(r.querySelectorAll('svg.lk-ic')).toHaveLength(2);
    decorateLinks(r, { vaultID: V, notes: NOTES, fromPath: 'Notas/Ideia.md', settings: { linkKindIcons: true, kindTones: false } });
    expect([...r.querySelectorAll('svg.lk-ic')].map((s) => (s as SVGElement).style.color)).toEqual(['', '']);
    decorateLinks(r, { vaultID: V, notes: NOTES, fromPath: 'Notas/Ideia.md', settings: { linkKindIcons: false, kindTones: true } });
    expect(r.querySelectorAll('svg.lk-ic')).toHaveLength(0);
    expect(r.querySelectorAll('a.md-lk')).toHaveLength(0);
  });
  it('icons are not part of the copied text', () => {
    const r = render('see [[Outra]] now');
    expect(r.textContent).toContain('see Outra now');
  });
  it('folders and attachments by path', () => {
    expect(decide(V, NOTES, 'Notas/Ideia.md', '../Projetos/', false, ON)?.icon).toBe('folder');
    expect(decide(V, NOTES, 'Notas/Ideia.md', '../docs/manual.pdf', false, ON)?.icon).toBe('attachment.pdf');
    expect(decide(V, NOTES, 'Notas/Ideia.md', 'foto.png', true, ON)?.icon).toBe('attachment.image');
  });
  it('resolves 500 links within budget (warm index, §8.4)', () => {
    const many = Array.from({ length: 2000 }, (_, i) => note(`pasta${i % 40}/nota ${i}.md`));
    const targets = Array.from({ length: 500 }, (_, i) => `nota ${(i * 7) % 2000}`);
    for (const t of targets) resolveLink(many, 'pasta1/x.md', t, true); // warm
    const t0 = cpuMs();
    for (const t of targets) decide(V, many, 'pasta1/x.md', t, true, ON);
    expect(cpuMs() - t0).toBeLessThan(20);
  });
});
