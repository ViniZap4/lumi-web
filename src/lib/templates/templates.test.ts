// lib/templates (SPEC-TEMPLATES §6.2): the executor calls carry the right
// args, the task under the caret is addressed like the planners do,
// template.insert plans on the live text with the template in ctx, and
// the example templates render.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as any[], reply: null as any, content: null as any }));
vi.mock('../api.ts', () => ({
  ops: async (_v: string, calls: unknown[], o: unknown) => {
    h.calls.push({ calls, o });
    return h.reply;
  },
  getNoteContent: async () => h.content,
  isNetworkError: () => false,
}));

import { EXAMPLE_TEMPLATES, createNote, planInsert, promoteAgendaItem, taskAddrAt } from './templates.ts';
import { renderTemplate } from '../ops/template-render.ts';
import { runOp } from '../ops/run.ts';

beforeEach(() => {
  h.calls = [];
});

describe('lib/templates', () => {
  it('note.create returns the created step id and the rule', async () => {
    h.reply = { results: [{ ok: true, op: 'note.create', result: { path: 'Projetos/2026-12-03 Plano.md', rule: 'Projetos' }, steps: [{ note: 'Projetos/2026-12-03 Plano.md', id: 'n9', create: true }] }], partial: false };
    const c = await createNote('v1', { path: 'Projetos/Plano' });
    expect(h.calls[0].calls).toEqual([{ op: 'note.create', args: { path: 'Projetos/Plano' } }]);
    expect(c).toEqual({ path: 'Projetos/2026-12-03 Plano.md', rule: 'Projetos', id: 'n9' });
  });

  it('a failed op throws its pt-BR message', async () => {
    h.reply = { results: [{ ok: false, op: 'note.create', error: { code: 'conflict', message_pt: 'Já existe algo com esse nome ou caminho.' } }], partial: false };
    await expect(createNote('v1', { path: 'x' })).rejects.toThrow('Já existe');
  });

  it('agenda items promote through task.promote / card.promote with the link style', async () => {
    h.reply = { changeset_id: 'cs1', results: [{ ok: true, op: 'task.promote', result: { note: 'Inbox/Ligar.md', link: '[Ligar](<Inbox/Ligar.md>)' }, steps: [{ note: 'Inbox/Ligar.md', id: 'n1', create: true }] }], partial: false };
    const p = await promoteAgendaItem('v1', { kind: 'task', note: 'Semana.md', addr: { h: 'abc', n: 0 } }, 'wiki');
    expect(h.calls[0].calls[0]).toEqual({ op: 'task.promote', args: { note: 'Semana.md', task: { h: 'abc', n: 0 } } });
    expect(h.calls[0].o).toEqual({ linkStyle: 'wiki' });
    expect(p).toMatchObject({ id: 'n1', path: 'Inbox/Ligar.md', changeset: 'cs1' });
    await promoteAgendaItem('v1', { kind: 'card', note: 'Quadro.md', addr: { id: 'x1' } });
    expect(h.calls[1].calls[0]).toEqual({ op: 'card.promote', args: { board: 'Quadro.md', card: { id: 'x1' } } });
  });

  it('taskAddrAt addresses the task under the caret (or null)', async () => {
    const text = '# T\n\n- [ ] Ligar para Ana 📅 2026-12-04\n- item\n';
    const at = text.indexOf('Ana');
    const addr = await taskAddrAt(text, at);
    const r = runOp('task.toggle', text, { task: addr }, { kind: 'markdown' });
    expect(r.ok).toBe(true);
    expect(await taskAddrAt(text, text.indexOf('item'))).toBeNull();
    expect(await taskAddrAt(text, 0)).toBeNull();
  });

  it('planInsert: rendered at the caret, frontmatter keys the note lacks as meta, cursor placed', async () => {
    h.content = { body: '## Ata {{date:DD/MM}}\n- Presentes: {{cursor}}\n', frontmatter: { id: 'm1', title: 'Ata', tags: ['ata'], status: 'aberta' } };
    const text = 'antes\n\ndepois\n';
    const plan = await planInsert({
      vaultID: 'v1',
      noteID: 'n1',
      notePath: 'Trabalho/Reunião.md',
      noteMeta: { title: 'Reunião', tags: ['trabalho'] },
      text,
      cursor: 6,
      bookName: 'Pessoal',
      cfg: { folder: 'Modelos', rules: [] },
      templateID: 'm1',
      template: { path: 'Modelos/Ata.md', name: 'Ata', kind: 'markdown' },
    });
    expect(plan.edits).toHaveLength(1);
    expect(plan.edits[0].from).toBe(6);
    expect(plan.edits[0].insert).toMatch(/^## Ata \d\d\/\d\d\n- Presentes: \n$/);
    expect(plan.meta).toEqual({ status: 'aberta', tags: ['trabalho', 'ata'] });
    expect(plan.cursor).toBe(6 + plan.edits[0].insert.indexOf('Presentes: ') + 'Presentes: '.length);
  });

  it('example templates render cleanly', () => {
    expect(EXAMPLE_TEMPLATES.map((t) => t.name)).toEqual(['Diário', 'Reunião', 'Projeto', 'Issue']);
    for (const t of EXAMPLE_TEMPLATES) {
      const r = renderTemplate(t.text, { title: 'X', date: '2026-12-03', time: '10:00:00', book: 'B', folder: '', source: '', task: '' });
      expect(r.text).not.toMatch(/\{\{/);
      expect(r.cursor).toBeGreaterThan(0);
    }
    expect(renderTemplate(EXAMPLE_TEMPLATES[0].text, { date: '2026-12-03' }).text).toContain('# quinta-feira, 3 de dezembro de 2026');
  });
});
