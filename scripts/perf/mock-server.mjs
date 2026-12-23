// Mock lumi-server for the headless canvas perf check (scripts/perf/canvas-perf.mjs).
//
// One origin serves the production bundle (dist/) AND a minimal v2 API +
// Yjs sync socket, so the CSP's 'self' covers everything. Not a real
// server: no persistence, one user, one book. Test-only.
//
//   node scripts/perf/mock-server.mjs [port]
//
// Control endpoints (perf driver):
//   POST /__ctl/remote?note=<id>&n=<count>&ms=<interval>  remote edits from a
//        server-side Y client (moves a node), broadcast to every socket.
//   GET  /__ctl/stats  request counters per route.
//
// MOCK_PEOPLE=1: each name that signs in is a person of its own, an op or a
// text edit moves the vault head (told 250 ms later, as the server coalesces
// it), and a socket that asks who is there is answered.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(process.env.DIST || path.resolve(here, '../../dist'));
const PORT = Number(process.argv[2] || process.env.PORT || 4777);
const VAULT = 'v1';
const NOW = '2026-11-24T10:00:00Z';

// ---- fixtures ------------------------------------------------------------------------------
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const sides = ['top', 'right', 'bottom', 'left'];
function bigCanvas(nNodes = 300, nEdges = 400) {
  const r = rng(42);
  const nodes = [];
  // 6 groups of 50 cards each.
  for (let g = 0; g < 6; g++) {
    const gx = (g % 3) * 2600;
    const gy = Math.floor(g / 3) * 2200;
    nodes.push({ id: `g${g}`, type: 'group', label: `Group ${g}`, x: gx - 40, y: gy - 60, width: 2500, height: 2100, color: String((g % 6) + 1) });
  }
  for (let i = 0; nodes.length < nNodes + 6; i++) {
    const g = i % 6;
    const gx = (g % 3) * 2600;
    const gy = Math.floor(g / 3) * 2200;
    const k = Math.floor(i / 6);
    const base = { id: `n${i}`, x: gx + (k % 7) * 340, y: gy + Math.floor(k / 7) * 260, width: 300, height: 200 };
    const t = i % 5;
    if (t === 0) nodes.push({ ...base, type: 'file', file: `notes/note-${i % 20}.md` });
    else if (t === 1) nodes.push({ ...base, type: 'link', url: `https://example.com/page/${i}` });
    else if (t === 2) nodes.push({ ...base, type: 'file', file: `img/pic-${i}.png` });
    else nodes.push({ ...base, type: 'text', text: `# Card ${i}\n\nSome **bold** text, a [[link]] and a list:\n\n- one\n- two\n- three ${'lorem ipsum '.repeat(4)}`, color: i % 7 === 0 ? '#3366ff' : undefined });
  }
  const cards = nodes.filter((n) => n.type !== 'group');
  const edges = [];
  for (let i = 0; i < nEdges; i++) {
    const a = cards[Math.floor(r() * cards.length)];
    let b = cards[Math.floor(r() * cards.length)];
    if (a === b) b = cards[(cards.indexOf(a) + 1) % cards.length];
    edges.push({ id: `e${i}`, fromNode: a.id, fromSide: sides[i % 4], toNode: b.id, toSide: sides[(i + 2) % 4], label: i % 9 === 0 ? `edge ${i}` : undefined, toEnd: 'arrow' });
  }
  return JSON.stringify({ nodes, edges }, null, '\t');
}
const smallCanvas = JSON.stringify(
  {
    nodes: [
      { id: 'a', type: 'text', text: 'Hello **canvas**', x: 0, y: 0, width: 250, height: 60 },
      { id: 'b', type: 'file', file: 'notes/note-1.md', x: 400, y: 0, width: 400, height: 300 },
      { id: 'c', type: 'link', url: 'https://example.com', x: 0, y: 200, width: 250, height: 100 },
    ],
    edges: [{ id: 'ab', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }],
  },
  null,
  2,
);
// Obsidian writes tabs, extra props, colors as strings, and nodes w/o width on groups' children etc.
const obsidianCanvas = `{
\t"nodes":[
\t\t{"id":"8a1b2c3d4e5f6071","type":"group","x":-300,"y":-200,"width":900,"height":600,"label":"Ideas","color":"4"},
\t\t{"id":"1b2c3d4e5f607182","type":"text","text":"Obsidian card","x":-260,"y":-140,"width":250,"height":60,"color":"1"},
\t\t{"id":"2c3d4e5f60718293","type":"file","file":"notes/note-2.md","x":40,"y":-140,"width":400,"height":400},
\t\t{"id":"3d4e5f60718293a4","type":"file","file":"notes/note-3.md","subpath":"#Heading","x":-260,"y":0,"width":250,"height":200},
\t\t{"id":"4e5f60718293a4b5","type":"link","url":"https://obsidian.md","x":-260,"y":260,"width":250,"height":100}
\t],
\t"edges":[
\t\t{"id":"5f60718293a4b5c6","fromNode":"1b2c3d4e5f607182","fromSide":"right","toNode":"2c3d4e5f60718293","toSide":"left","color":"2"},
\t\t{"id":"60718293a4b5c6d7","fromNode":"3d4e5f60718293a4","fromSide":"bottom","toNode":"4e5f60718293a4b5","toSide":"top","label":"see"}
\t]
}`;

const notes = new Map(); // id -> {path,title,kind,body}
function addNote(id, p, body, kind, frontmatter = {}) {
  notes.set(id, { id, path: p, title: path.basename(p).replace(/\.(md|canvas)$/, ''), kind: kind ?? (p.endsWith('.canvas') ? 'canvas' : 'markdown'), body, frontmatter });
}
for (let i = 0; i < 20; i++) addNote(`note-${i}`, `notes/note-${i}.md`, `# Note ${i}\n\n${'Paragraph with *text* and `code`.\n\n'.repeat(30)}`);
addNote('readme', 'README.md', '# Readme\n\nA markdown note beside the canvases.\n');
addNote('small', 'small.canvas', smallCanvas);
addNote('big', 'big.canvas', bigCanvas());
addNote('empty', 'empty.canvas', '{"nodes":[],"edges":[]}');
addNote('obsidian', 'obsidian.canvas', obsidianCanvas);
// Owner screenshot: a canvas and a markdown note both titled "test"; a board.
addNote('test-canvas', 'test.canvas', smallCanvas);
addNote('test-md', 'test.md', '# test\n\nA markdown note named like the canvas.\n');
addNote('board', 'board.md', '## Todo\n\n- [ ] pack\n- [ ] tickets [[README]]\n- [ ] visa\n\n## Doing\n\n- [ ] route\n\n## Done\n\n- [x] plan\n', 'markdown', { 'kanban-plugin': 'board' });
// Showcase note for prose / motion screenshots (every markdown feature).
addNote('showcase', 'Showcase.md', [
  '# Field notes: the river project',
  '',
  'A **rich** sample with *emphasis*, ~~struck~~ text, ==a highlight==, `inline code`, a [[README]] link and an [external one](https://example.com). Tagged #research #design/motion #lumi.',
  '',
  '## Goals and scope',
  '',
  'Footnotes work too[^1]. Lists carry accent markers:',
  '',
  '- Survey the **north bank** before the rains',
  '- Map *every* inlet',
  '  - nested item with `code`',
  '1. First ordered step',
  '2. Second ordered step',
  '',
  '- [x] Buy waders',
  '- [ ] Calibrate the sensor',
  '',
  '### Measurements',
  '',
  '| Site | Depth (m) | Flow | Notes |',
  '|---|---:|---:|---|',
  '| A1 | 1.20 | 0.8 | clear |',
  '| B2 | 2.45 | 1.3 | silty |',
  '| C3 | 0.70 | 0.4 | reeds |',
  '| D4 | 3.10 | 2.1 | fast |',
  '',
  '#### Sensor code',
  '',
  '```ts',
  '// Read the gauge and smooth it',
  'export async function read(id: string): Promise<number> {',
  '  const raw = await gauge.sample(id, { window: 32 });',
  '  return raw.reduce((a, b) => a + b, 0) / raw.length; // mean',
  '}',
  '```',
  '',
  '> Rivers are roads which move, and which carry us whither we desire to go.',
  '> — *Pascal*',
  '',
  '> [!note] Note',
  '> Callouts keep their own semantic colour.',
  '',
  '> [!tip] Tip',
  '> Measure at dawn when the wind is still.',
  '',
  '> [!warning] Warning',
  '> The east bank is unstable after rain.',
  '',
  '> [!danger] Danger',
  '> Never wade alone above 1.5 m.',
  '',
  '##### Small heading',
  '',
  'Press <kbd>Ctrl</kbd> + <kbd>S</kbd> to save.',
  '',
  '---',
  '',
  '[^1]: Footnotes sit at the end, quietly.',
  '',
].join('\n'));
for (let i = 0; i < 14; i++) addNote(`log-${i}`, `journal/2026-11-${String(10 + i).padStart(2, '0')}.md`, `# Day ${i + 1}\n\n## Morning\n\nWalked the ${i % 2 ? 'north' : 'south'} bank.\n\n## Afternoon\n\n- logged depth\n- **cleaned** the gauge\n\n${'A quiet paragraph about the water and the light. '.repeat(6)}\n`);
// The owner's "Exemplos" book (batch 2026-12-02): a board with metadata
// tokens, multi-line and transclusion cards, the canvas that shows file
// nodes, and the notes they embed. MOCK_EXEMPLOS=1 (screenshots); the
// e2e specs create their own copies, so the visual baselines keep the tree.
if (process.env.MOCK_EXEMPLOS) {
  const ex = (f) => fs.readFileSync(path.join(here, 'fixtures/exemplos', f), 'utf8');
  addNote('quadro', 'Projetos/Quadro do projeto.md', ex('Quadro do projeto.md'), 'markdown', { 'kanban-plugin': 'board', 'lumi-wip': { Fazendo: 2, 'Revisão': 1 } });
  addNote('mapa', 'Projetos/Mapa.canvas', ex('Mapa.canvas'));
  addNote('blocos', 'Componentes/Blocos reutilizáveis.md', ex('Blocos reutilizáveis.md'));
  addNote('texto-citacoes', 'Formatação/Texto e citações.md', ex('Texto e citações.md'));
  addNote('agenda-datas', 'Formatação/Agenda e datas.md', ex('Agenda e datas.md'));
}
// MOCK_DATES=1 (SPEC-DATES screenshots): dated tasks, a board with dated
// cards, a canvas with dated nodes, a trip note with a span and today's
// daily note, all relative to the real today so the agenda fills up.
if (process.env.MOCK_DATES) {
  const t0 = new Date();
  const day = (n) => {
    const d = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  addNote('semana', 'Semana.md', [
    '# Semana', '',
    `- [ ] Pagar o aluguel 📅 ${day(-2)} #casa`,
    `- [ ] Ligar para a **Ana** sobre o contrato 📅 ${day(0)} (@${day(0)} 15:30) @ana`,
    `- [ ] Regar as plantas 🔁 every week 📅 ${day(0)}`,
    `- [ ] Revisar o relatório trimestral [due:: ${day(1)}] ⏫`,
    `- [ ] Consulta no dentista 📅 ${day(3)} (@${day(3)} 09:00)`,
    // a reminder that came due two minutes ago: the reminder toast fires on load
    `- [ ] Tomar o remédio 📅 ${day(0)} (@${day(0)} ${(() => { const d = new Date(Date.now() - 120_000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); })()})`,
    `- [ ] Renovar o passaporte 📅 ${day(12)} #docs`,
    '- [ ] Ler *Pequeno manual antirracista*',
    `- [x] Enviar a fatura 📅 ${day(-1)} ✅ ${day(-1)}`, '',
  ].join('\n'));
  addNote('quadro-datas', 'Projetos/Lançamento.md', [
    '## A fazer', '',
    `- [ ] Revisar PR do login @{${day(0)}} @@{10:00} #p1`,
    `- [ ] Planejar a sprint @{${day(2)}} (@${day(2)} 09:00)`,
    `- [ ] Backup semanal @{${day(4)}} @@{22:00} 🔁 every week`,
    '- [ ] Escrever o changelog — ver [releases](https://github.com/ViniZap4/lumi/releases)', '',
    '## Fazendo', '',
    `- [ ] Página de preços @{${day(-1)}} #site`,
    `- [ ] Pesquisa com usuários @{${day(6)}} @ana`, '',
    '## Feito', '', '**Complete**',
    `- [x] Deploy do beta @{${day(-3)}}`, '', '',
    '%% kanban:settings', '```', '{"kanban-plugin":"board"}', '```', '%%',
  ].join('\n'), 'markdown', { 'kanban-plugin': 'board' });
  addNote('mapa-datas', 'Projetos/Roteiro.canvas', JSON.stringify({ nodes: [
    { id: 'k1', type: 'text', text: `Kickoff 📅 ${day(1)}`, x: 0, y: 0, width: 220, height: 70 },
    { id: 'k2', type: 'text', text: `Beta fechado 📅 ${day(5)} (@${day(5)} 14:00)`, x: 260, y: 160, width: 220, height: 70, color: '4' },
    { id: 'k3', type: 'text', text: `Lançamento 📅 ${day(9)}`, x: 520, y: 40, width: 220, height: 70, color: '6' },
    { id: 'k4', type: 'text', text: 'Ideias soltas — [Svelte](https://svelte.dev)', x: 80, y: 260, width: 220, height: 70 },
    { id: 'k6', type: 'link', url: 'https://obsidian.md', x: 520, y: 260, width: 240, height: 110 },
    { id: 'k5', type: 'file', file: `Diário/${day(0)}.md`, x: 800, y: 0, width: 260, height: 160 },
  ], edges: [{ id: 'e1', fromNode: 'k1', fromSide: 'right', toNode: 'k2', toSide: 'left' }, { id: 'e2', fromNode: 'k2', fromSide: 'right', toNode: 'k3', toSide: 'left' }] }, null, '\t'));
  // A timed note with an end time (calendar: resize its block's end).
  addNote('workshop-hoje', 'Workshop de revisão.md', '# Workshop de revisão\n', 'markdown', { title: 'Workshop de revisão', start: `${day(0)}T16:00`, end: `${day(0)}T17:30` });
  addNote('viagem', 'Viagem a Lisboa.md', '# Viagem a Lisboa\n\nRoteiro e reservas.\n', 'markdown', { start: day(8), end: day(11), title: 'Viagem a Lisboa' });
  addNote('diario-hoje', `Diário/${day(0)}.md`, `# ${day(0)}\n\n- [ ] Revisar a agenda do dia\n`);
  addNote('diario-ontem', `Diário/${day(-1)}.md`, `# ${day(-1)}\n\nDia calmo.\n`);
  addNote('modelo', 'Modelos/Diário.md', '# {{date:DD/MM/YYYY}}\n\n## Tarefas\n\n- [ ] \n');
  // SPEC-TEMPLATES screenshots: two more templates (the folder rules are
  // in bookSettings below).
  addNote('modelo-reuniao', 'Modelos/Reunião.md', '# {{title}}\n\n- Data: {{date:DD/MM/YYYY}} {{time}}\n- Participantes: {{cursor}}\n\n## Pauta\n\n## Decisões\n\n## Próximos passos\n\n- [ ] \n', 'markdown', { tags: ['reunião'] });
  addNote('modelo-projeto', 'Modelos/Projeto.md', '# {{title}}\n\n> Criado em {{date:dddd, D [de] MMMM}} no livro {{book}}.\n\n## Objetivo\n\n{{cursor}}\n\n## Tarefas\n\n- [ ] \n', 'markdown', { status: 'ativo', tags: ['projeto'] });
}

// MOCK_PM=1 (project management + task statuses, SPEC-PROJECTS): a demo
// project "Lumi App" (key APP) with a closed and a current sprint, two
// milestones, two epics, issues, and a note showing every task status.
// Dates are relative to today so the current sprint is always current.
if (process.env.MOCK_PM) {
  const t0 = new Date();
  const d = (n) => { const x = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const P = 'Projetos/Lumi App';
  const add = (p, body, fm, kind = 'markdown') => addNote(p.replace(/\.md$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase(), p, body, kind, fm);
  add(`${P}/project.md`, '# Lumi App\n\nO aplicativo de notas em markdown, com sincronização ao vivo.\n', { lumi: 'project', key: 'APP', title: 'Lumi App', status: 'active', owner: 'ana', cadence: '2w', start: d(-28), target: d(45) });
  add(`${P}/backlog.md`, ['## Ideias', '', '- [ ] [APP-9 Exportar PDF](<notas/APP-9 Exportar PDF.md>) ^b9', '- [ ] [APP-10 Atalhos globais](<notas/APP-10 Atalhos globais.md>) ^b10', '- [ ] Tema de alto contraste [est:: 2]', '', '## Pronto', '', '- [ ] [APP-7 Busca por tags](<notas/APP-7 Busca por tags.md>) ^b7', '- [ ] [APP-8 Lixeira](<notas/APP-8 Lixeira.md>) ^b8', '', '## Refinar', '', '- [?] Sincronizar anexos grandes [est:: 8]', ''].join('\n'), { 'kanban-plugin': 'board' });
  // Two older closed sprints, so Relatórios has a velocity history.
  add(`${P}/sprints/S0.md`, ['## A fazer', '', '', '## Feito', '', '**Complete**', `- [x] Protótipo do editor [est:: 5] ✅ ${d(-31)}`, `- [x] Pesquisa com usuários [est:: 3] ✅ ${d(-30)}`, `- [x] Design do app [est:: 4] ✅ ${d(-29)}`, ''].join('\n'), { lumi: 'sprint', 'kanban-plugin': 'board', start: d(-42), end: d(-29), status: 'closed', goal: 'Protótipo', capacity: 12 });
  add(`${P}/sprints/S-1.md`, ['## A fazer', '', '', '## Feito', '', '**Complete**', `- [x] Escolher a stack [est:: 2] ✅ ${d(-45)}`, `- [x] Repositório e CI [est:: 3] ✅ ${d(-44)}`, ''].join('\n'), { lumi: 'sprint', 'kanban-plugin': 'board', start: d(-56), end: d(-43), status: 'closed', goal: 'Fundação', capacity: 8 });
  add(`${P}/sprints/S1.md`, ['## A fazer', '', '', '## Fazendo', '', '', '## Feito', '', '**Complete**', `- [x] [APP-1 Login](<../notas/APP-1 Login.md>) ^s1 ✅ ${d(-17)}`, `- [x] [APP-2 Logout](<../notas/APP-2 Logout.md>) ^s2 ✅ ${d(-16)}`, `- [x] Ajustes de layout [est:: 2] ✅ ${d(-15)}`, ''].join('\n'), { lumi: 'sprint', 'kanban-plugin': 'board', start: d(-28), end: d(-15), status: 'closed', goal: 'Autenticação', capacity: 10 });
  add(`${P}/sprints/S2.md`, ['## A fazer', '', '- [ ] [APP-5 Notificações](<../notas/APP-5 Notificações.md>) ^s5', `- [!] Corrigir crash no iPad [est:: 2] ➕ ${d(-3)}`, '', '## Fazendo', '', '- [/] [APP-3 Perfil](<../notas/APP-3 Perfil.md>) ^s3', '- [/!] [APP-6 Modo offline](<../notas/APP-6 Modo offline.md>) ^s6', '', '## Revisão', '', '- [ ] [APP-4 Avatar](<../notas/APP-4 Avatar.md>) ^s4', '', '## Feito', '', '**Complete**', `- [x] Revisar textos [est:: 1] ✅ ${d(-6)}`, `- [-] Spike de push nativo [est:: 2] ❌ ${d(-4)}`, ''].join('\n'), { lumi: 'sprint', 'kanban-plugin': 'board', start: d(-14), end: d(-1 + 7), status: 'active', goal: 'Perfil e modo offline', capacity: 18 });
  add(`${P}/milestones/Beta.md`, '# Beta\n\nPrimeira versão pública para testadores.\n\n- [x] Escopo fechado\n- [ ] Lançar no TestFlight\n', { lumi: 'milestone', title: 'Beta', status: 'aberto', due: d(10), goal: 'Testadores usando o app' });
  add(`${P}/milestones/1.0.md`, '# 1.0\n\nLançamento nas lojas.\n', { lumi: 'milestone', title: '1.0', status: 'aberto', due: d(40) });
  add(`${P}/milestones/Alpha.md`, '# Alpha\n', { lumi: 'milestone', title: 'Alpha', status: 'concluído', due: d(-20) });
  add(`${P}/epicos/Autenticação.md`, '# Autenticação\n', { lumi: 'epic', title: 'Autenticação', status: 'aberto', milestone: '[Beta](../milestones/Beta.md)', owner: 'ana', color: '4', start: d(-28), target: d(5) });
  add(`${P}/epicos/Offline.md`, '# Offline\n', { lumi: 'epic', title: 'Offline', status: 'aberto', milestone: '[1.0](../milestones/1.0.md)', owner: 'bruno', color: '5', start: d(-10), target: d(30) });
  const issue = (n, title, fm) => add(`${P}/notas/APP-${n} ${title}.md`, `# ${title}\n\n## Critérios\n\n- [ ] Pronto para revisão\n`, { lumi: 'issue', title, ...fm });
  issue(1, 'Login', { status: 'Feito', est: 3, assignee: 'ana', epic: '[Autenticação](../epicos/Autenticação.md)', priority: 'p1', labels: ['auth'] });
  issue(2, 'Logout', { status: 'Feito', est: 2, assignee: 'ana', epic: '[Autenticação](../epicos/Autenticação.md)', labels: ['auth'] });
  issue(3, 'Perfil', { status: 'Fazendo', est: 5, assignee: 'bruno', epic: '[Autenticação](../epicos/Autenticação.md)', due: d(4), priority: 'p2' });
  issue(4, 'Avatar', { status: 'Revisão', est: 2, assignee: 'carla', epic: '[Autenticação](../epicos/Autenticação.md)', labels: ['ui'] });
  issue(5, 'Notificações', { status: 'A fazer', est: 3, assignee: 'bruno', milestone: '[Beta](../milestones/Beta.md)', due: d(6) });
  issue(6, 'Modo offline', { status: 'Fazendo', est: 8, assignee: 'ana', epic: '[Offline](../epicos/Offline.md)', priority: 'p1', labels: ['sync'] });
  issue(7, 'Busca por tags', { status: 'Pronto', est: 3, epic: '[Offline](../epicos/Offline.md)' });
  issue(8, 'Lixeira', { status: 'Pronto', est: 2, milestone: '[1.0](../milestones/1.0.md)' });
  issue(9, 'Exportar PDF', { status: 'Ideias', est: 5, labels: ['export'] });
  issue(10, 'Atalhos globais', { status: 'Ideias' });
  add('Marcações.md', ['# Marcações', '', 'Cada marcação é um status do livro; clique para avançar, botão direito para escolher.', '',
    '- [ ] A fazer', '- [x] Feito', '- [/] Em andamento', '- [-] Cancelado', '- [>] Adiado', '- [<] Agendado', '- [!] Importante', '- [?] Dúvida',
    '- [x!] Feito e importante', '- [/?] Em andamento, com dúvida', '- [ *] A fazer, em destaque', '',
    '- [*] Destaque', '- ["] Citação', '- [i] Info', '- [b] Marcador', '- [I] Ideia', '- [p] Prós', '- [c] Contras', '- [l] Local', ''].join('\n'), {});
  add('Tabela de issues.md', '# Tabela de issues\n\nUma visão de tabela sobre a pasta de issues.\n', { 'lumi-view': 'table', folder: `${P}/notas`, columns: ['title', 'status', 'assignee', 'est', 'due'] });
}
// Favicons for the MOCK_DATES link fixtures: a rounded tile in the
// site's colour with a lighter centre (no external fetches, ever).
const FAV_COLORS = { 'github.com': [36, 41, 47], 'svelte.dev': [255, 62, 0], 'developer.mozilla.org': [0, 0, 0], 'pt.wikipedia.org': [120, 120, 120], 'obsidian.md': [124, 58, 237] };
function faviconPNG(host) {
  const c = FAV_COLORS[host];
  if (!c) return null;
  const N = 32;
  const rows = [];
  for (let y = 0; y < N; y++) {
    const row = [0];
    for (let x = 0; x < N; x++) {
      const dx = Math.max(0, Math.abs(x - 15.5) - 10), dy = Math.max(0, Math.abs(y - 15.5) - 10);
      const inside = dx * dx + dy * dy <= 36;
      const centre = Math.hypot(x - 15.5, y - 15.5) < 7;
      const [r, g, b] = centre ? c.map((v) => Math.min(255, v + 150)) : c;
      row.push(r, g, b, inside ? 255 : 0);
    }
    rows.push(...row);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
}
if (process.env.MOCK_DATES) {
  addNote('links', 'Links úteis.md', [
    '# Links úteis', '',
    'O código está no [GitHub](https://github.com/ViniZap4/lumi) e a UI usa [Svelte](https://svelte.dev/docs/svelte).',
    'Referência: [MDN — Web APIs](https://developer.mozilla.org/pt-BR/docs/Web/API), <https://pt.wikipedia.org/wiki/Markdown> e um site sem ícone: [exemplo](https://sem-icone.example.org/x).', '',
    '- Notas compatíveis com [Obsidian](https://obsidian.md)',
    '- Uma nota interna: [[Semana]]',
    '- Em código não: `https://github.com`', '',
  ].join('\n'));
}
// MOCK_KINDS: colours and styles by kind (SPEC-CORES-TIPOS): issues of
// every type, a project, an overview, a cycle, a release, a template, a
// daily note, a board, a canvas and a note linking to all of them.
if (process.env.MOCK_KINDS) {
  const k = (id, p, fm, body) => addNote(id, p, body ?? `# ${path.basename(p).replace(/\.md$/, '')}\n\nUma nota de exemplo.\n`, 'markdown', fm);
  k('k-bug', 'Issues/LUMI-12 Login quebra.md', { lumi: 'issue', type: 'bug', key: 'LUMI-12', status: 'A fazer' });
  k('k-feat', 'Issues/LUMI-13 Exportar PDF.md', { lumi: 'issue', type: 'feature', key: 'LUMI-13' });
  k('k-epic', 'Issues/LUMI-14 Offline.md', { lumi: 'issue', type: 'epic', key: 'LUMI-14' });
  k('k-hot', 'Issues/LUMI-15 Crash no iPad.md', { lumi: 'issue', type: 'hotfix', key: 'LUMI-15' });
  k('k-spike', 'Issues/LUMI-16 Pesquisa.md', { lumi: 'issue', type: 'spike', key: 'LUMI-16' });
  k('k-proj', 'Projetos/Web.md', { lumi: 'project' });
  k('k-over', 'Projetos/Visão geral.md', { lumi: 'project', scope: 'all' });
  k('k-cycle', 'Ciclos/2026-12.md', { lumi: 'cycle' });
  k('k-rel', 'Releases/v1.md', { lumi: 'release' });
  k('k-tpl', 'Modelos/Reunião.md', {});
  k('k-day', 'Diário/2026-12-10.md', {});
  addNote('k-board', 'Quadros/Casa.md', '## A fazer\n\n- [ ] Ver [[LUMI-12 Login quebra]]\n- [ ] Ler [Web](../Projetos/Web.md)\n\n## Feito\n\n- [x] [[v1]]\n', 'markdown', { 'kanban-plugin': 'board' });
  addNote('k-map', 'Mapas/Arquitetura.canvas', JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: '## Links\n\n- [[LUMI-13 Exportar PDF]]\n- [[Visão geral]]\n- [[Nada]]', x: 0, y: 0, width: 320, height: 200 }], edges: [] }));
  k('k-links', 'Notas/Tipos.md', {}, [
    '# Links por tipo', '',
    'Uma nota comum: [[Ideia]]. Um bug: [[LUMI-12 Login quebra]]. Uma feature: [LUMI-13](../Issues/LUMI-13%20Exportar%20PDF.md).',
    '', 'Épico [[LUMI-14 Offline]], hotfix [[LUMI-15 Crash no iPad]] e um tipo fora do registro [[LUMI-16 Pesquisa]].',
    '', 'Projeto [Web](../Projetos/Web.md), [[Visão geral]], ciclo [[2026-12]], versão [[v1]], quadro [[Casa]], canvas [[Arquitetura.canvas]].',
    '', 'Modelo [[Reunião]], nota do dia [[2026-12-10]], pasta [Projetos](../Projetos/), e um link sem destino: [[Nota que não existe]].',
    '', 'Externos ficam com o ícone do site: [lumi](https://example.org). Em código nada muda: `[[Ideia]]`.', '',
  ].join('\n'));
  k('k-idea', 'Notas/Ideia.md', {});
  k('k-sub', 'Projetos/Arquivo/2025.md', {});
}
// MOCK_KINDS: folder styles (SPEC-CORES-TIPOS §7, `explorer.folders`).
const kindFolders = [
  { path: 'Projetos', tone: 'primary', icon: 'folder.star' },
  { path: 'Issues', tone: 'danger', icon: 'folder.inbox' },
  { path: 'Notas', icon: 'folder.journal' },
  { path: 'Mapas', tone: '4' },
  { path: 'Diário', tone: 'info', inherit: false },
  { path: 'Sumiu', tone: 'warning' },
];

addNote('invalid', 'invalid.canvas','{"nodes":[{"id":"x","type":"text","text":"broken",');
// Extra notes for a check script: MOCK_EXTRA_NOTES=<file.json> holding
// [{ "id", "path", "body" }] (scripts/perf/no-remote-requests.mjs).
if (process.env.MOCK_EXTRA_NOTES) {
  for (const n of JSON.parse(fs.readFileSync(process.env.MOCK_EXTRA_NOTES, 'utf8'))) addNote(n.id, n.path, n.body);
}

// ---- Yjs docs ------------------------------------------------------------------------------
const docs = new Map(); // id -> {doc, awareness, conns:Set}
function docFor(id) {
  let d = docs.get(id);
  if (d) return d;
  const doc = new Y.Doc();
  doc.getText('content').insert(0, notes.get(id)?.body ?? '');
  const awareness = new awarenessProtocol.Awareness(doc);
  awareness.setLocalState(null);
  d = { doc, awareness, conns: new Set() };
  doc.on('update', (update, origin) => {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    syncProtocol.writeUpdate(enc, update);
    const msg = encoding.toUint8Array(enc);
    for (const c of d.conns) if (c !== origin) c.send(msg);
    const n = notes.get(id);
    if (n) n.body = doc.getText('content').toString();
    touch(id);
  });
  awareness.on('update', ({ added, updated, removed }, origin) => {
    const changed = added.concat(updated, removed);
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 1);
    encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(awareness, changed));
    const msg = encoding.toUint8Array(enc);
    for (const c of d.conns) c.send(msg);
  });
  docs.set(id, d);
  return d;
}
const b64 = (u8) => Buffer.from(u8).toString('base64');
// The client reads the text type name from the session; find it.
// (editor-session uses ydoc.getText('content') — verified by the driver: canvas renders.)

// ---- MOCK_DATES executor: the web's own TS planners (node strips types) ------------------------
const bookSettings = {
  timezone: 'America/Sao_Paulo',
  daily: { folder: 'Diário', format: 'YYYY-MM-DD', template: 'Modelos/Diário.md' },
  templates: { folder: 'Modelos' },
  rules: [
    { folder: 'Projetos', template: 'Modelos/Projeto.md', name: '{{date:YYYY-MM-DD}} {{title}}' },
    { folder: 'Reuniões', template: 'Modelos/Reunião.md', name: '{{date:YYYY-MM-DD}} {{title}}', promote_target: true },
  ],
};
// MOCK_QV=1 (with MOCK_PM=1): the "Quadro vivo" (docs/SPEC-QUADRO-VIVO.md)
// — a projects-v2 book with a branching flow (Revisão over Reprovado, a
// return Reprovado → Fazendo), issues with tasks, overdue dates, trails and
// [!comment] threads, and a note board with `lumi-flow`.
const QV_STATUSES = [
  { id: 'backlog', name: 'Backlog', category: 'backlog', default: true, step: 0 },
  { id: 'todo', name: 'A fazer', category: 'todo', step: 1 },
  { id: 'doing', name: 'Fazendo', category: 'active', step: 2, to: ['review'] },
  { id: 'review', name: 'Revisão', category: 'active', step: 3, to: ['done', 'rejected'], tone: 'secondary' },
  { id: 'rejected', name: 'Reprovado', category: 'active', step: 3, to: ['doing'], icon: 'cross', tone: 'danger' },
  { id: 'done', name: 'Feito', category: 'done', step: 4 },
  { id: 'canceled', name: 'Cancelado', category: 'canceled' },
];
const QV_TYPES = [{ id: 'epic', name: 'Épico', level: 0 }, { id: 'feature', name: 'Feature', level: 1 }, { id: 'task', name: 'Tarefa', level: 2, default: true }, { id: 'bug', name: 'Bug', level: 2, tone: 'danger' }];
if (process.env.MOCK_QV) {
  Object.assign(bookSettings, { projects: { model: 2, folders: { issues: 'Issues', cycles: 'Ciclos', releases: 'Releases' } }, issues: { prefix: 'LUMI', flow_policy: 'free' }, issue_statuses: QV_STATUSES, issue_types: QV_TYPES });
  const t0 = new Date();
  const d = (n) => { const x = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const P = 'Projetos/Meus testes.md';
  addNote('qv-project', P, '# Meus testes\n\nO projeto do quadro vivo.\n', 'markdown', { lumi: 'project', title: 'Meus testes', status: 'active' });
  let rank = 0;
  const issue = (key, title, type, status, body, extra = {}) => {
    rank++;
    addNote('qv-' + key.toLowerCase(), `Issues/${key} ${title}.md`, body, 'markdown', { lumi: 'issue', key, title, type, status, projects: [P], rank: 'a' + String(rank).padStart(3, '0'), ...extra });
  };
  issue('LUMI-261', 'Barra de progresso das tarefas', 'feature', 'backlog', '- [ ] Spec das contagens\n- [ ] Vetores\n- [ ] Mac e web\n');
  issue('LUMI-264', 'Issue segue as tarefas', 'feature', 'backlog', '- [ ] Regras nas configurações do projeto\n- [ ] Um desfazer só\n');
  issue('LUMI-260', 'Cursor atrás do ponto de escrita no soft wrap', 'bug', 'todo', `- [ ] Reproduzir no Mac (Live) 📅 ${d(-3)}\n- [ ] Conferir no Source\n- [ ] Conferir no web\n`, { trail: { path: 'backlog todo', visits: 'backlog:1 todo:1', returns: 0 } });
  issue('LUMI-241', 'Teclado no painel flutuante', 'bug', 'doing', '- [x] J/K chegam ao corpo\n- [x] Tab alterna o foco\n- [/] f rotula o painel\n- [ ] Esc fecha e volta ao card\n', { trail: { path: 'backlog todo doing', visits: 'backlog:1 doing:1 todo:1', returns: 0 } });
  issue('LUMI-258', 'Link de nota abre o Finder (-50)', 'bug', 'doing', `- [x] Resolver pelo nome\n- [/] Nunca abrir file:// no sistema 📅 ${d(-1)}\n- [-] Embed no painel\n- [ ] Teste de regressão 📅 ${d(1)}\n`, { trail: { path: 'todo doing', visits: 'doing:1 todo:1', returns: 0 } });
  issue('LUMI-246', 'Issue não some ao mudar status', 'bug', 'review', [
    '- [x] Aspas no frontmatter', '- [x] Teste unknownListQuotes', '', '## Comentários', '',
    '> [!comment]- @vinizap · 2026-12-07 21:02 ^c1', '> Movi para Revisão e a issue sumiu do quadro.', '',
    '> [!comment]- @vinizap (agente) · 2026-12-07 21:20 · re ^c1 ^c2', '> As aspas de `projects` eram removidas ao salvar. Corrigido (8817556).', '',
  ].join('\n'), { trail: { path: 'todo doing review', visits: 'doing:1 review:1 todo:1', returns: 0 } });
  issue('LUMI-251', 'hjkl no Quadro do projeto', 'bug', 'rejected', [
    '- [x] Dono do sink por instância', '- [x] Log de diagnóstico', '- [ ] Dono confirma no app', '', '## Comentários', '',
    '> [!comment] @vinizap · 2026-12-07 22:24 ^c1', '> Continua sem hjkl no Quadro. O `l` mostra **no link here** e o Tab não abre o painel.', '',
    '> [!comment] @vinizap (agente) · 2026-12-07 22:31 · re ^c1 ^c2', '> Causa achada: o sink de teclas era apagado pelo `onDisappear` da instância antiga. Corrigido em 96eb3bc, pode testar de novo @vinizap?', '',
    '> [!comment] @vinizap · 2026-12-08 09:10 · re ^c1 ^c3', '> Voltou depois de reabrir o app.', '',
  ].join('\n'), { trail: { path: 'todo doing review rejected', visits: 'doing:1 rejected:1 review:1 todo:1', returns: 0 } });
  issue('LUMI-221', 'Memória do card por coluna', 'task', 'done', '- [x] Lembrar o card, não o número\n- [x] Teste\n', { trail: { path: 'todo doing review rejected doing review done', visits: 'done:1 doing:2 rejected:1 review:2 todo:1', returns: 1 } });
  // A note board with a flow (§2.2).
  addNote('qv-board', 'Quadros/Fluxo.md', [
    '## Backlog', '', '- [ ] Ideias soltas', '', '## A fazer', '', '- [ ] Escrever o post', '\t- [x] Rascunho', '\t- [ ] Revisar', '', '## Fazendo', '', '- [ ] Gravar o vídeo', '\t- [x] Roteiro', '\t- [/] Cenário', '\t- [ ] Edição', '',
    '## Revisão', '', '- [ ] Thumbnail', '', '## Reprovado', '', '- [ ] Legenda automática', '', '## Concluído', '', '**Complete**', '- [x] Microfone novo', '',
  ].join('\n'), 'markdown', { 'kanban-plugin': 'board', 'lumi-flow': { steps: [['Backlog'], ['A fazer'], ['Fazendo'], ['Revisão', 'Reprovado'], ['Concluído']], to: { 'Revisão': ['Concluído', 'Reprovado'], Reprovado: ['Fazendo'] }, policy: 'free', tones: { Reprovado: 'danger' } } });
  // MOCK_QV2=1: the panel as a note (SPEC-QUADRO-VIVO §11, LUMI-291 shots):
  // an issue with a link, tasks, a parent embed, a trail with a return and a
  // timeline of threads; a note board whose card is only an embed (LUMI-235).
  // MOCK_CYCLES=n (N3 shots): n two-week cycles ending one past the active
  // one (today inside it), points on the issues, goals, capacities, and one
  // issue a close carried out of the previous cycle.
  const NC = Number(process.env.MOCK_CYCLES || 0);
  if (NC > 0) {
    const goals = ['Sincronização offline', 'Editor rápido', 'Quadro vivo', 'Atalhos do teclado', 'Relatórios', 'Busca por propriedades'];
    const path = (k) => `Ciclos/S${k}.md`;
    const act = Math.max(1, NC - 1);
    for (let k = 1; k <= NC; k++) {
      const off = (k - act) * 14 - 7;
      const status = k < act ? 'closed' : k === act ? 'active' : 'planned';
      addNote('qv-cycle-' + k, path(k), `# S${k}\n`, 'markdown', { lumi: 'cycle', title: `S${k}`, start: d(off), end: d(off + 13), status, goal: goals[k % goals.length], capacity: 12 + (k % 3) * 4 });
    }
    const keys = [...notes.values()].filter((n) => n.frontmatter?.lumi === 'issue');
    keys.forEach((n, i) => {
      const fm = n.frontmatter;
      fm.est = [1, 2, 3, 5, 8][i % 5];
      if (i % 3 === 0) return;
      const k = i % 4 === 1 ? act : Math.max(1, act - 1 - (i % Math.min(act, 30)));
      fm.cycle = path(k);
      if (fm.status === 'done' || k < act) { fm.status = k < act && i % 5 !== 2 ? 'done' : fm.status; if (fm.status === 'done') fm.closed_at = d((k - act) * 14 + 3); }
    });
    for (let k = 1; k < act; k++) {
      for (let j = 0; j < (k * 7) % 4 + 1; j++) issue(`LUMI-${600 + k * 5 + j}`, `Entrega ${k}.${j + 1}`, 'task', 'done', '', { cycle: path(k), est: [2, 3, 5][(k + j) % 3], closed_at: d((k - act) * 14 + 2) });
    }
    // Every fourth closed cycle delivered under 80 % of its plan (warning ticks).
    for (let k = 4; k < act; k += 4) issue(`LUMI-${590 - k}`, `Sobra do S${k}`, 'task', 'todo', '', { cycle: path(k), est: 8 });
    // The prototype's row density: labels, priority bars, due chips (late, soon), avatars.
    const dens = [['ux', 'keymap'], ['sync'], ['sync', 'offline'], [], ['web']];
    keys.forEach((n, i) => {
      const fm = n.frontmatter;
      if (dens[i % 5].length) fm.labels = dens[i % 5];
      fm.priority = ['p1', 'p0', 'p2', undefined, 'p1'][i % 5];
      if (!fm.priority) delete fm.priority;
      if (i % 3 !== 2) fm.due = d([-2, 1, 6][i % 3]);
      fm.assignee = ['vinizap', 'ana', 'bruno', 'carla'][i % 4];
    });
    if (act > 1) issue('LUMI-599', 'Exportar o relatório em CSV', 'task', 'todo', '', { cycle: path(act), carried: [path(act - 1)], est: 3, assignee: 'ana' });
  }
  if (process.env.MOCK_QV2) {
    // A plain note with a comments section (the quiet note, §10.5).
    addNote('qv-ata', 'Notas/Ata da revisão.md', ['# Ata da revisão', '', 'Revisamos o painel e o quadro. Ficou combinado:', '', '- [x] Linha de propriedades fechada por padrão', '- [ ] Conversas no rodapé da nota', '', '## Comentários', '', '> [!comment] @ana · 2026-12-09 18:40 ^c1', '> Fechamos a ordem das propriedades?', '', '> [!comment] @vinizap · 2026-12-10 09:05 · re ^c1 ^c2', '> Sim: status, prioridade, responsável, data.', '', '> [!comment] @bruno · 2026-12-10 11:30 ^c3', '> Falta o print do tema claro.', ''].join('\n'), 'markdown', { title: 'Ata da revisão', tags: ['revisão', 'design'], fonte: 'reunião semanal' });
    addNote('qv-lumi-137', 'Notas/LUMI-137 Explorador do Mac.md', '# LUMI-137 Explorador do Mac\n\nA coluna do meio fica vazia ao navegar entre pastas várias vezes; os filhos aparecem deslocados.\n\n- [ ] reproduzir\n', 'markdown', { title: 'LUMI-137 Explorador do Mac' });
    issue('LUMI-222', 'Teste do painel da issue', 'feature', 'doing', [
      '# Teste do painel da issue', '',
      'Quadro: projeto [Meus testes](<../Projetos/Meus testes.md>)', '', '## O que conferir', '', '- [ ] Navegar pelo explorador entre pastas', '- [x] As pastas de projeto ficam escondidas', '',
      '## Issue', '', '![[LUMI-137 Explorador do Mac]]', '', '## Comentários', '',
      '> [!comment]- @vinizap · 2026-12-07 21:02 ^c1', '> Movi para Revisão e a issue sumiu do quadro. Era o filtro de status.', '',
      '> [!comment]- @ana · 2026-12-07 21:20 · re ^c1 ^c2', '> Era o filtro.', '',
      '> [!comment] @vinizap · 2026-12-08 09:10 ^c3', '> ## Resumo', '>', '> Voltou depois de reabrir o app:', '>', '> - o índice não reabria', '> - `reload()` agora roda no foco', '>', '> @ana pode olhar?', '',
      '> [!comment] @ana · 2026-12-08 09:30 · re ^c3 ^c4', '> Olhei: **resolvido** no 8817556.', '',
    ].join('\n'), { priority: 'p1', assignee: 'vinizap', trail: { path: 'todo doing review doing', visits: 'doing:2 review:1 todo:1', returns: 1, at: '2026-12-08T08:00:00-03:00' } });
    addNote('qv-links', 'Quadros/Links.md', ['## A fazer', '', '- [ ] ![[LUMI-137 Explorador do Mac]]', '- [ ] Um cartão comum', '', '## Feito', '', '**Complete**', '- [x] Pronto', ''].join('\n'), 'markdown', { 'kanban-plugin': 'board' });
  }
  // MOCK_LINKS=1 (with MOCK_QV2): external links on LUMI-222 (SPEC-PROJECTS §3.4): one of each kind, a titled one and
  // a hand-written item that breaks the rules (shown as inert text).
  if (process.env.MOCK_QV2 && process.env.MOCK_LINKS) {
    notes.get('qv-lumi-222').frontmatter.links = [
      'https://forge.example/acme/app/pull/12',
      'https://forge.example/acme/app/commit/0123456789abcdef0123456789abcdef01234567',
      'https://forge.example/acme/app.git',
      '[Build log](https://ci.example/runs/981)',
      'http://insecure.example/x',
    ];
  }
  // MOCK_PROPS=1 (with MOCK_QV2): typed properties (docs/SPEC-PROPRIEDADES.md):
  // LUMI-222 gets dates, tags and free keys of every type; the book settings
  // carry a `properties:` schema; a few notes carry tags for the tags index.
  if (process.env.MOCK_QV2 && process.env.MOCK_PROPS) {
    const n = notes.get('qv-lumi-222');
    Object.assign(n.frontmatter, { start: d(-2), due: d(5), labels: ['painel', 'web'], est: 3, cliente: 'Acme', revisao: d(9), aprovado: false, horas: 12.5, relacionado: 'Notas/LUMI-137 Explorador do Mac.md', revisor: '@ana', aliases: ['painel da issue'] });
    Object.assign(bookSettings, { properties: { cliente: { type: 'select', options: ['Acme', 'Globex', 'Initech'] }, revisor: 'person', revisao: 'date', relacionado: 'note' } });
    notes.get('qv-lumi-241').frontmatter.labels = ['teclado', 'painel'];
    notes.get('qv-lumi-258').frontmatter.labels = ['links', 'mac'];
    notes.get('qv-lumi-137').frontmatter.tags = ['explorador', 'mac'];
  }
  // MOCK_LONG=1: long columns (LUMI-290 shots): a plain note board and a
  // flow board with a 30-card lane, and 24 more issues in Fazendo.
  if (process.env.MOCK_LONG) {
    const many = (n, p) => Array.from({ length: n }, (_, i) => `- [ ] ${p} ${i + 1}`).join('\n');
    addNote('qv-long', 'Quadros/Longo.md', ['## A fazer', '', many(30, 'Cartão'), '', '## Fazendo', '', many(3, 'Em curso'), '', '## Feito', '', '**Complete**', '- [x] Pronto', ''].join('\n'), 'markdown', { 'kanban-plugin': 'board' });
    addNote('qv-long-flow', 'Quadros/Fluxo longo.md', ['## Backlog', '', many(2, 'Ideia'), '', '## Fazendo', '', many(30, 'Cartão'), '', '## Revisão', '', many(3, 'Revisar'), '', '## Reprovado', '', many(2, 'Voltar'), '', '## Concluído', '', '**Complete**', '- [x] Feito', ''].join('\n'), 'markdown', { 'kanban-plugin': 'board', 'lumi-flow': { steps: [['Backlog'], ['Fazendo'], ['Revisão', 'Reprovado'], ['Concluído']], to: { 'Revisão': ['Concluído', 'Reprovado'], Reprovado: ['Fazendo'] }, policy: 'free', tones: { Reprovado: 'danger' } } });
    for (let i = 0; i < 24; i++) issue(`LUMI-${400 + i}`, `Tarefa longa ${i + 1}`, 'task', 'doing', '- [ ] Fazer\n');
  }
}
let calendars = [{ id: 'c0', name: 'Trabalho', prefix: 'lpc_Wq81Zr', books: [VAULT], created_at: NOW, last_used_at: NOW }];
let planners = null;
// Node strips types but refuses TS parameter properties (IssueRegistry,
// the flow graph): fall back to an esbuild bundle of the planners.
async function loadPlanners() {
  try {
    return await import('../../src/lib/ops/run.ts');
  } catch (e) {
    if (!/ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX|parameter property|ERR_MODULE_NOT_FOUND/.test(String(e))) throw e;
    const { build } = await import('esbuild');
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lumi-mock-')), 'run.mjs');
    process.on('exit', () => fs.rmSync(path.dirname(out), { recursive: true, force: true }));
    await build({ entryPoints: [path.resolve(here, '../../src/lib/ops/run.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, conditions: ['lumi-source'], logLevel: 'silent' });
    return await import(out + '?t=' + Date.now());
  }
}
const kindOf = (n) => (n.kind === 'canvas' ? 'canvas' : n.frontmatter?.['kanban-plugin'] ? 'board' : 'markdown');
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function applyEdits(id, edits) {
  const n = notes.get(id);
  const d = docFor(id);
  const t = d.doc.getText('content');
  d.doc.transact(() => {
    for (const e of [...edits].sort((a, b) => b.from - a.from)) {
      if (e.to > e.from) t.delete(e.from, e.to - e.from);
      if (e.insert) t.insert(e.from, e.insert);
    }
  });
  n.body = t.toString();
}
async function datesOps(inp) {
  planners ??= await loadPlanners();
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  const ctx = { frontmatter: 'external', today: localToday(), now: `${localToday()}T${hhmm}`, book: 'Perf Book', daily: bookSettings.daily, templates: bookSettings.templates, rules: bookSettings.rules, link_style: inp.link_style || undefined };
  const results = [];
  for (const o of inp.ops || []) {
    if (planners.isMulti(o.op)) {
      const all = {};
      const byPath = new Map();
      for (const n of notes.values()) {
        all[n.path] = { text: n.body, kind: kindOf(n), meta: n.frontmatter ?? {} };
        byPath.set(n.path, n.id);
      }
      const r = planners.runMulti(o.op, { notes: all, paths: [...byPath.keys()] }, o.args, ctx);
      if (!r.ok) {
        results.push({ ok: false, op: o.op, error: { code: r.error.code, message_pt: r.error.message_pt } });
        continue;
      }
      const steps = [];
      for (const st of r.out.steps) {
        if (st.create) {
          const id = st.note.replace(/\.(md|canvas)$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
          const body = st.edits.map((e) => e.insert).join('');
          addNote(id, st.note, body, st.kind === 'canvas' ? 'canvas' : 'markdown', st.meta?.set ?? {});
          steps.push({ note: st.note, id, create: true });
        } else if (byPath.has(st.note)) {
          if (st.edits.length) applyEdits(byPath.get(st.note), st.edits);
          steps.push({ note: st.note, id: byPath.get(st.note) });
        }
      }
      const result = r.out.result;
      if (o.op === 'agenda.read') for (const it of result.items) it.note_id = byPath.get(it.note);
      results.push({ ok: true, op: o.op, result, steps });
      continue;
    }
    const n = notes.get(o.note);
    if (!n) {
      results.push({ ok: false, op: o.op, error: { code: 'not_found', message_pt: 'Nota não encontrada.' } });
      continue;
    }
    const r = planners.runOp(o.op, n.body, o.args, { ...ctx, kind: kindOf(n), meta: n.frontmatter ?? {} });
    if (!r.ok) {
      results.push({ ok: false, op: o.op, error: { code: r.error.code, message_pt: r.error.message_pt } });
      continue;
    }
    if (r.out.edits.length) applyEdits(n.id, r.out.edits);
    if (r.out.meta) {
      const fm = { ...(n.frontmatter ?? {}), ...(r.out.meta.set ?? {}) };
      for (const k of r.out.meta.unset ?? []) delete fm[k];
      n.frontmatter = fm;
    }
    results.push({ ok: true, op: o.op, note: n.id, result: r.out.result });
  }
  return { changeset_id: 'cs_' + Date.now(), results };
}


// MOCK_PM: a generic executor over the TS planners (multi-note ops get
// every note of the book; single-note ops their note by id). Creates,
// edits and meta patches are applied to the in-memory notes.
async function pmOps(inp) {
  planners ??= await loadPlanners();
  const ctx = { frontmatter: 'external', today: localToday(), daily: bookSettings.daily, task_statuses: bookSettings.task_statuses, link_style: inp.link_style || undefined };
  if (process.env.MOCK_QV) Object.assign(ctx, { projects: { model: 2, prefix: 'LUMI', folders: { issues: 'Issues' } }, issue_statuses: QV_STATUSES, issue_types: QV_TYPES, author: 'admin', agent: false, now: new Date().toISOString(), tz: 'America/Sao_Paulo', flow_policy: bookSettings.issues?.flow_policy, me: 'admin' });
  const results = [];
  const byPathId = () => new Map([...notes.values()].map((n) => [n.path, n]));
  for (const o of inp.ops || []) {
    if (planners.isMulti(o.op)) {
      const all = {};
      for (const n of notes.values()) all[n.path] = { text: n.body, kind: kindOf(n), meta: n.frontmatter ?? {} };
      // The TS planners leave the rank to the server: a plain one is made here.
      const near = PEOPLE && o.op === 'issue.move' ? (o.args.before ?? o.args.after) : null;
      const { before: _b, after: _a, ...unranked } = o.args;
      const r = planners.runMulti(o.op, { notes: all, paths: Object.keys(all) }, near ? unranked : o.args, ctx);
      if (!r.ok) {
        results.push({ ok: false, op: o.op, error: { code: r.error.code, message_pt: r.error.message_pt } });
        continue;
      }
      if (near) {
        const at = (k) => [...notes.values()].find((n) => n.frontmatter?.key === k || n.path === k);
        const ranks = [...notes.values()].filter((n) => n.frontmatter?.rank && n !== at(o.args.issue)).map((n) => n.frontmatter.rank).sort();
        const x = at(near).frontmatter.rank;
        at(o.args.issue).frontmatter.rank = (o.args.after ? x : (ranks[ranks.indexOf(x) - 1] ?? 'a')) + 'V';
      }
      const steps = [];
      if (!inp.dry_run) {
        for (const st of r.out.steps) {
          const ix = byPathId();
          if (st.create) {
            const id = st.note.replace(/\.(md|canvas)$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
            const body = st.edits.map((e) => e.insert).join('');
            addNote(id, st.note, body, st.kind === 'canvas' ? 'canvas' : 'markdown', st.meta?.set ?? {});
            steps.push({ note: st.note, id, create: true });
            continue;
          }
          const n = ix.get(st.note);
          if (!n) continue;
          if (st.edits.length) applyEdits(n.id, st.edits);
          if (st.meta) {
            const fm = { ...(n.frontmatter ?? {}), ...(st.meta.set ?? {}) };
            for (const k of st.meta.unset ?? []) delete fm[k];
            n.frontmatter = fm;
          }
          if (st.move_to) n.path = st.move_to;
          steps.push({ note: st.note, id: n.id });
        }
      }
      const result = r.out.result;
      if (o.op === 'agenda.read') for (const it of result.items) it.note_id = byPathId().get(it.note)?.id;
      results.push({ ok: true, op: o.op, result, steps });
      continue;
    }
    const n = notes.get(o.note);
    if (!n) {
      results.push({ ok: false, op: o.op, error: { code: 'not_found', message_pt: 'Nota não encontrada.' } });
      continue;
    }
    const r = planners.runOp(o.op, n.body, o.args, { ...ctx, kind: kindOf(n), meta: n.frontmatter ?? {}, path: n.path });
    if (!r.ok) {
      results.push({ ok: false, op: o.op, error: { code: r.error.code, message_pt: r.error.message_pt } });
      continue;
    }
    if (!inp.dry_run) {
      if (r.out.edits.length) applyEdits(n.id, r.out.edits);
      if (r.out.meta) {
        const fm = { ...(n.frontmatter ?? {}), ...(r.out.meta.set ?? {}) };
        for (const k of r.out.meta.unset ?? []) delete fm[k];
        n.frontmatter = fm;
      }
    }
    results.push({ ok: true, op: o.op, note: n.id, result: r.out.result });
  }
  return { changeset_id: 'cs_' + Date.now(), results };
}
// ---- HTTP ----------------------------------------------------------------------------------
const stats = {};
const user = { id: 'u1', username: 'admin', display_name: 'Admin' };
const vault = { id: VAULT, slug: 'book', name: 'Perf Book', created_by: 'u1', created_at: NOW, owner_user_id: 'u1', head: 1, role: 'Admin', can_edit: true };
// MOCK_KINDS: the note DTO `meta` of SPEC-CORES-TIPOS §3.1 (CT3 server).
const KIND_KEYS = ['lumi', 'type', 'scope', 'lumi-view', 'kanban-plugin', 'overview'];
const kindMeta = (fm) => { const m = Object.fromEntries(KIND_KEYS.filter((k) => fm?.[k] != null).map((k) => [k, fm[k]])); return Object.keys(m).length ? { meta: m } : {}; };
const PEOPLE = !!process.env.MOCK_PEOPLE;
const feeds = new Set();
const changed = new Map(); // note id -> {seq, at}
let headSeq = 1;
let headTimer = null;
function touch(id) {
  if (!PEOPLE) return;
  changed.set(id, { seq: ++headSeq, at: new Date().toISOString() });
  headTimer ??= setTimeout(() => {
    headTimer = null;
    for (const f of feeds) f.write(`event: vault.head\ndata: ${JSON.stringify({ vault_id: VAULT, seq: headSeq })}\n\n`);
  }, 250);
}
const personOf = (token) => (PEOPLE && token?.startsWith('tok-') ? { id: 'u-' + token.slice(4), username: token.slice(4), display_name: token[4].toUpperCase() + token.slice(5) } : user);
const summary = (n) => ({ id: n.id, vault_id: VAULT, path: n.path, title: n.title, created_at: NOW, updated_at: changed.get(n.id)?.at ?? NOW, kind: n.kind, crdt_epoch: 'e1', ...(process.env.MOCK_KINDS ? kindMeta(n.frontmatter) : {}), ...(process.env.MOCK_PROPS && Array.isArray(n.frontmatter?.tags) ? { tags: n.frontmatter.tags } : {}) });
const ADMIN_CAPS = ['vault.read', 'vault.manage', 'note.read', 'note.create', 'note.edit', 'note.delete', 'members.manage', 'roles.manage', 'invites.manage', 'comment'];

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };

let remoteTimers = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
    return res.end();
  }
  if (p.startsWith('/api/') || p.startsWith('/__ctl/')) {
    const key = req.method + ' ' + p.replace(/notes\/[^/]+/, 'notes/:id');
    stats[key] = (stats[key] || 0) + 1;
  }
  if (p === '/__ctl/stats') return json(res, 200, stats);
  if (p === '/__ctl/reset') {
    for (const k of Object.keys(stats)) delete stats[k];
    return json(res, 200, {});
  }
  if (p === '/__ctl/remote') {
    const id = u.searchParams.get('note');
    const count = Number(u.searchParams.get('n') || 50);
    const ms = Number(u.searchParams.get('ms') || 50);
    const d = docFor(id);
    let i = 0;
    const t = setInterval(() => {
      const yt = d.doc.getText('content');
      const s = yt.toString();
      // Move the first numeric "x" by one (a minimal remote edit like a peer's drag).
      const m = /"x":\s*(-?\d+)/.exec(s);
      if (m) {
        const at = m.index + m[0].length - m[1].length;
        d.doc.transact(() => {
          yt.delete(at, m[1].length);
          yt.insert(at, String(Number(m[1]) + 1));
        }, 'remote-peer');
      }
      if (++i >= count) clearInterval(t);
    }, ms);
    remoteTimers.push(t);
    return json(res, 200, { ok: true });
  }
  // M3 public reader (/p/:slug): anonymous; records whether any auth leaked.
  if (p === '/api/public/books/demo' || p.startsWith('/api/public/books/demo/notes/')) {
    if (req.headers.authorization || req.headers['x-lumi-token'] || req.headers.cookie) stats.publicAuthLeaks = (stats.publicAuthLeaks ?? 0) + 1;
    const pub = [...notes.values()].filter((n) => n.id === 'showcase' || n.id === 'small');
    if (p === '/api/public/books/demo') return json(res, 200, { name: 'Demo público', notes: pub.map((n) => ({ id: n.id, path: n.path, title: n.title, kind: n.kind, updated_at: NOW })) });
    const n = notes.get(decodeURIComponent(p.slice('/api/public/books/demo/notes/'.length)));
    if (!n || !pub.includes(n)) return json(res, 404, { error: 'not_found' });
    return json(res, 200, { id: n.id, path: n.path, title: n.title, kind: n.kind, updated_at: NOW, body: n.body });
  }
  if (p === '/api/info') return json(res, 200, { name: 'mock', version: 'mock', protocol: 2, registration: process.env.MOCK_REGISTRATION || 'open' });
  if (p === '/api/auth/login' && PEOPLE) {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const token = 'tok-' + String(JSON.parse(raw || '{}').username || 'admin').replace(/\W/g, '');
      json(res, 200, { token, expires_at: '2099-01-01T00:00:00Z', user: personOf(token) });
    });
    return;
  }
  if (p === '/api/auth/login') return json(res, 200, { token: 'tok', expires_at: '2099-01-01T00:00:00Z', user });
  if (p === '/api/auth/logout') return json(res, 204);
  if (p === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'access-control-allow-origin': '*' });
    res.write(': hello\n\n');
    feeds.add(res);
    req.on('close', () => feeds.delete(res));
    if (process.env.MOCK_BOOKS) res.write(`event: hello\ndata: ${JSON.stringify({ protocol: 2, user_id: 'u1', vaults: ['v1', 'v2', 'v3', 'v4', 'v5'].map((vault_id) => ({ vault_id, seq: 1, role: 'Admin', can_edit: true })) })}\n\n`);
    // MOCK_QV: two comment.added events (ids only) for "Conversas" in Início.
    if (process.env.MOCK_QV && !process.env.MOCK_BOOKS) res.write(`event: hello\ndata: ${JSON.stringify({ protocol: 2, user_id: 'u1', vaults: [{ vault_id: VAULT, seq: 1, role: 'Admin', can_edit: true }] })}\n\n`);
    if (process.env.MOCK_QV) {
      const ev = (o) => res.write(`event: comment.added\ndata: ${JSON.stringify({ vault_id: VAULT, origin: 'web', ...o })}\n\n`);
      setTimeout(() => {
        ev({ note_id: 'qv-lumi-246', comment_id: 'c1', author_id: 'u1', mentions: [], created_at: new Date(Date.now() - 3 * 3600e3).toISOString() });
        ev({ note_id: 'qv-lumi-251', comment_id: 'c2', re: 'c1', author_id: 'u9', origin: 'ai:mcp', mentions: ['u1'], created_at: new Date(Date.now() - 40 * 60e3).toISOString() });
      }, 300);
    }
    const t = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => clearInterval(t));
    return;
  }
  // MOCK_AI=1: the AI layer (SPEC-AI) — a shared book with AI on, one
  // agent token and one pending confirmation (screenshots of the banner
  // and the confirmation dialog).
  if (process.env.MOCK_AI) {
    const soon = () => new Date(Date.now() + 100_000).toISOString();
    if (p === `/api/vaults/${VAULT}/ai-policy`) return json(res, 200, { policy: 'allowed', effective: 'allowed', shared: true, set_by: 'u2', set_by_username: 'ana', set_at: NOW });
    if (p === '/api/agent-tokens') return json(res, 200, { agent_tokens: [{ id: 't1', prefix: 'lpk_Ab12Cd34', name: 'Claude Code no Mac', runtime: 'mcp', provider: 'anthropic', books: '*', scope: ['read', 'write', 'destructive'], origin: 'ai:mcp', created_at: NOW, expires_at: '2027-03-01T00:00:00Z', last_used_at: NOW, revoked_at: null, active: true }] });
    if (p === '/api/ai/consents') return json(res, 200, { ai_consents: [{ id: 'c1', provider: 'anthropic', vault_id: null, scope: 'always', created_at: NOW, updated_at: NOW }] });
    if (p === '/api/ai/confirmations') return json(res, 200, { confirmations: [{ id: 'lcf_1', vault_id: VAULT, token_id: 't1', run_id: 'r1', reasons: ['destructive', 'tainted'], summary: { ops: ['task.delete', 'card.delete'], notes: ['showcase'], adds_remote_urls: true }, status: 'pending', created_at: NOW, expires_at: soon() }] });
    const d = /^\/api\/ai\/confirmations\/([^/]+)\/(approve|deny)$/.exec(p);
    if (d && req.method === 'POST') return json(res, 200, { id: d[1], status: d[2] === 'approve' ? 'approved' : 'denied' });
  }
  if (p === '/api/users/me') return json(res, 200, personOf(req.headers['x-lumi-token'] ?? req.headers.authorization?.replace('Bearer ', '')));
  // MOCK_HOME=1 (Início screenshots): a second book with a small agenda,
  // so Hoje and Livros show more than one book.
  if (process.env.MOCK_HOME) {
    const v2 = { ...vault, id: 'v2', slug: 'pessoal', name: 'Pessoal', head: 1 };
    if (p === '/api/vaults') return json(res, 200, { vaults: [vault, v2] });
    if (p === '/api/vaults/v2') return json(res, 200, v2);
    if (p === '/api/vaults/v2/changes') return json(res, 200, { notes: [], deleted: [], head: 1, more: false });
    if (p === '/api/vaults/v2/notes' && req.method === 'GET') return json(res, 200, { notes: [], limit: 50, offset: 0 });
    if (p === '/api/vaults/v2/ops' && req.method === 'POST') {
      const t0 = new Date();
      const d = (n) => { const x = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
      const items = [
        { kind: 'task', note: 'Casa.md', note_id: 'casa', order: 1, title: 'Renovar o seguro do carro', date: d(-4), due: d(-4), overdue: true, done: false, addr: { h: 'a', n: 0 } },
        { kind: 'task', note: 'Casa.md', note_id: 'casa', order: 2, title: 'Comprar pão', date: d(0), due: d(0), time: '08:30', done: false, addr: { h: 'b', n: 0 } },
      ];
      return json(res, 200, { results: [{ ok: true, result: { from: d(0), to: d(0), today: d(0), items } }] });
    }
  }
  // MOCK_BOOKS=1 (book switcher screenshots): a handful of empty books
  // beside the perf book, so the switcher has a list to show.
  if (process.env.MOCK_BOOKS) {
    const extra = [['v2', 'Pessoal'], ['v3', 'Anotações de estudo'], ['v4', 'Receitas'], ['v5', 'Viagem 2027']].map(([id, name]) => ({ ...vault, id, slug: id, name, head: 1 }));
    if (p === '/api/vaults') return json(res, 200, { vaults: [vault, ...extra] });
    const m = /^\/api\/vaults\/(v[2-5])(\/.*)?$/.exec(p);
    if (m) {
      const v = extra.find((x) => x.id === m[1]);
      if (!m[2]) return json(res, 200, v);
      if (m[2] === '/changes') return json(res, 200, { notes: [], deleted: [], head: 1, more: false });
      if (m[2] === '/notes' && req.method === 'GET') return json(res, 200, { notes: [], limit: 50, offset: 0 });
      if (m[2] === '/members') return json(res, 200, { members: [] });
      if (m[2] === '/roles') return json(res, 200, { roles: [] });
      return json(res, 200, {});
    }
  }
  // Site icons (GET /api/favicons/:host, MOCK_DATES): a flat 32 px tile
  // per known host, 404 for the rest (the client shows the globe).
  if (process.env.MOCK_DATES && p.startsWith('/api/favicons/')) {
    const png = faviconPNG(decodeURIComponent(p.slice('/api/favicons/'.length)));
    if (!png) return json(res, 404, { error: 'favicon_not_found' });
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400', ETag: '"mock"' });
    return res.end(png);
  }
  if (p === '/api/vaults') return json(res, 200, { vaults: [vault] });
  if (p === `/api/vaults/${VAULT}`) return json(res, 200, vault);
  if (p === `/api/vaults/${VAULT}/members`) return json(res, 200, { members: [{ vault_id: VAULT, user_id: 'u1', role_id: 'r1', username: 'admin', display_name: 'Admin', role_name: 'Admin', capabilities: ADMIN_CAPS, joined_at: NOW }, ...(process.env.MOCK_PROPS ? ['ana', 'vinizap', 'bruno'].map((u, i) => ({ vault_id: VAULT, user_id: 'u' + (i + 2), role_id: 'r1', username: u, display_name: u[0].toUpperCase() + u.slice(1), role_name: 'Editor', capabilities: ADMIN_CAPS, joined_at: NOW })) : [])] });
  if (p === `/api/vaults/${VAULT}/roles`) return json(res, 200, { roles: [{ id: 'r1', vault_id: VAULT, name: 'Admin', capabilities: ADMIN_CAPS, is_seed: true }] });
  if (p === `/api/vaults/${VAULT}/changes` && PEOPLE) {
    const after = Number(u.searchParams.get('after') || 0);
    return json(res, 200, { notes: [...changed].filter(([, c]) => c.seq > after).map(([id, c]) => ({ ...summary(notes.get(id)), change_seq: c.seq })), deleted: [], head: headSeq, more: false });
  }
  if (p === `/api/vaults/${VAULT}/changes`) return json(res, 200, { notes: [], deleted: [], head: 1, more: false });
  // Executor (SPEC-OPS §10), only what the board needs headless:
  // `lane.setWip` writes the note's frontmatter `lumi-wip`.
  if (process.env.MOCK_KINDS && p === `/api/vaults/${VAULT}/settings` && req.method === 'PATCH') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const patch = JSON.parse(raw || '{}');
      if (Array.isArray(patch.explorer?.folders)) kindFolders.splice(0, kindFolders.length, ...patch.explorer.folders);
      json(res, 200, { timezone: 'America/Sao_Paulo', daily: { folder: 'Diário' }, templates: { folder: 'Modelos' }, explorer: { folders: kindFolders } });
    });
    return;
  }
  if (process.env.MOCK_KINDS && p === `/api/vaults/${VAULT}/settings` && req.method === 'GET') {
    return json(res, 200, { timezone: 'America/Sao_Paulo', daily: { folder: 'Diário' }, templates: { folder: 'Modelos' }, explorer: { folders: kindFolders },
      issue_types: [{ id: 'epic', name: 'Épico', level: 0 }, { id: 'feature', name: 'Feature', level: 1 }, { id: 'task', name: 'Tarefa', level: 2, default: true }, { id: 'bug', name: 'Bug', level: 2 }, { id: 'chore', name: 'Manutenção', level: 2 }, { id: 'hotfix', name: 'Hotfix', level: 2 }] });
  }
  if (process.env.MOCK_DATES) {
    if (p === `/api/vaults/${VAULT}/settings`) {
      if (req.method === 'PATCH') {
        let raw = '';
        req.on('data', (c) => (raw += c));
        req.on('end', () => {
          Object.assign(bookSettings, JSON.parse(raw || '{}'));
          json(res, 200, bookSettings);
        });
        return;
      }
      return json(res, 200, bookSettings);
    }
    if (p === '/api/calendars' && req.method === 'GET') return json(res, 200, { calendars });
    if (p === '/api/calendars' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const inp = JSON.parse(raw || '{}');
        const token = 'lpc_' + 'Q3x9'.repeat(10) + 'abc';
        const cal = { id: 'c' + (calendars.length + 1), name: inp.name || 'lumi', prefix: token.slice(0, 10), books: inp.books || [], created_at: new Date().toISOString() };
        calendars.unshift(cal);
        json(res, 201, { token, path: `/api/calendars/${token}.ics`, calendar: cal });
      });
      return;
    }
    const cd = /^\/api\/calendars\/([^/]+)$/.exec(p);
    if (cd && req.method === 'DELETE') {
      calendars = calendars.filter((c) => c.id !== cd[1]);
      res.writeHead(204, { 'access-control-allow-origin': '*' });
      return res.end();
    }
  }
  // MOCK_PM: the book settings modal's other tabs read empty lists.
  if (process.env.MOCK_PM && req.method === 'GET') {
    const empty = { invites: { invites: [] }, federations: { federations: [] }, 'federation-invites': { invites: [] }, 'federated-members': { members: [] }, 'ai-policy': { policy: 'off', effective: 'off', shared: false } };
    const k = p.slice(`/api/vaults/${VAULT}/`.length);
    if (p.startsWith(`/api/vaults/${VAULT}/`) && k in empty) return json(res, 200, empty[k]);
  }
  if (process.env.MOCK_PM && p === `/api/vaults/${VAULT}/settings`) {
    if (req.method === 'PATCH') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const patch = JSON.parse(raw || '{}');
        if (Array.isArray(patch.task_statuses) && !patch.task_statuses.length) delete bookSettings.task_statuses;
        Object.assign(bookSettings, patch.task_statuses?.length === 0 ? { ...patch, task_statuses: undefined } : patch);
        json(res, 200, { ...bookSettings, task_statuses_custom: !!bookSettings.task_statuses });
      });
      return;
    }
    return json(res, 200, { ...bookSettings, task_statuses_custom: !!bookSettings.task_statuses });
  }
  if (p === `/api/vaults/${VAULT}/ops` && req.method === 'POST' && process.env.MOCK_PM) {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => void pmOps(JSON.parse(raw || '{}')).then((out) => { for (const r of out.results) for (const st of r.steps ?? []) touch(st.id); json(res, 200, out); }, (e) => json(res, 500, { error: 'internal', message: String(e) })));
    return;
  }
  if (p === `/api/vaults/${VAULT}/ops` && req.method === 'POST' && process.env.MOCK_DATES) {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => void datesOps(JSON.parse(raw || '{}')).then((out) => json(res, 200, out), (e) => json(res, 500, { error: 'internal', message: String(e) })));
    return;
  }
  if (p === `/api/vaults/${VAULT}/ops` && req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const inp = JSON.parse(raw || '{}');
      const results = (inp.ops || []).map((o) => {
        const n = notes.get(o.note);
        if (o.op !== 'lane.setWip' || !n) return { ok: false, error: { code: 'invalid_args', message_pt: 'Operação indisponível no mock.' } };
        const w = { ...(n.frontmatter['lumi-wip'] || {}) };
        const lane = o.args?.lane?.title ?? o.args?.lane;
        if (o.args?.limit == null) delete w[lane];
        else w[lane] = o.args.limit;
        n.frontmatter = { ...n.frontmatter, 'lumi-wip': w };
        return { ok: true };
      });
      json(res, 200, { results });
    });
    return;
  }
  if (p === `/api/vaults/${VAULT}/notes` && req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const inp = JSON.parse(raw || '{}');
      const canvas = inp.kind === 'canvas';
      const base = String(inp.title || 'untitled').replace(/\.(md|canvas)$/i, '');
      const id = base.replace(/[^a-z0-9/-]+/gi, '-').toLowerCase();
      // Like the server: allow-listed frontmatter (`kanban-plugin`) on create.
      const fm = inp.frontmatter && typeof inp.frontmatter['kanban-plugin'] === 'string' ? { 'kanban-plugin': inp.frontmatter['kanban-plugin'] } : {};
      // Test hook (not the server's contract): seed WIP limits.
      if (inp.frontmatter?.['lumi-wip']) fm['lumi-wip'] = inp.frontmatter['lumi-wip'];
      if (inp.frontmatter?.['lumi-flow']) fm['lumi-flow'] = inp.frontmatter['lumi-flow'];
      addNote(id, base + (canvas ? '.canvas' : '.md'), inp.body || (canvas ? '{"nodes":[],"edges":[]}\n' : ''), canvas ? 'canvas' : 'markdown', fm);
      json(res, 201, summary(notes.get(id)));
    });
    return;
  }
  if (p === `/api/vaults/${VAULT}/notes` && req.method === 'GET') {
    const all = [...notes.values()].map(summary);
    const off = Number(u.searchParams.get('offset') || 0);
    const lim = Number(u.searchParams.get('limit') || 1000);
    return json(res, 200, { notes: all.slice(off, off + lim), limit: lim, offset: off });
  }
  const m = /^\/api\/vaults\/v1\/notes\/([^/]+)(?:\/(content|snapshot|state-vector|ws-ticket|diff))?$/.exec(p);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const n = notes.get(id);
    if (!n) return json(res, 404, { error: 'not_found' });
    if (!m[2]) return json(res, 200, summary(n));
    if (m[2] === 'content') return json(res, 200, { id, vault_id: VAULT, path: n.path, frontmatter: n.frontmatter ?? {}, body: n.body, kind: n.kind });
    if (m[2] === 'ws-ticket') {
      if (process.env.MOCK_LEGACY_TOKEN) return json(res, 404, { error: 'not_found' }); // legacy ?token= mode
      return json(res, 201, { ticket: 't' + Math.random().toString(36).slice(2), expires_at: new Date(Date.now() + 30000).toISOString(), crdt_epoch: 'e1' });
    }
    const d = docFor(id);
    if (m[2] === 'snapshot') return json(res, 200, { id, path: n.path, text: n.body, vector_clock: b64(Y.encodeStateVector(d.doc)), state: b64(Y.encodeStateAsUpdate(d.doc)), crdt_epoch: 'e1' });
    if (m[2] === 'state-vector') return json(res, 200, { id, crdt_epoch: 'e1', state_vector: b64(Y.encodeStateVector(d.doc)) });
    return json(res, 404, { error: 'not_found' });
  }
  if (p.startsWith('/api/')) {
    console.error('[mock] unhandled', req.method, p);
    return json(res, 404, { error: 'not_found' });
  }
  // static + SPA fallback
  let f = path.join(DIST, p);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

// ---- y-websocket ----------------------------------------------------------------------------
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://x');
  const m = /^\/api\/vaults\/v1\/notes\/([^/]+)\/sync$/.exec(u.pathname);
  if (!m) return socket.destroy();
  stats['WS sync'] = (stats['WS sync'] || 0) + 1;
  wss.handleUpgrade(req, socket, head, (ws) => {
    const d = docFor(decodeURIComponent(m[1]));
    ws.binaryType = 'arraybuffer';
    d.conns.add(ws);
    const send = (enc) => ws.readyState === 1 && ws.send(encoding.toUint8Array(enc));
    ws.on('message', (data) => {
      const dec = decoding.createDecoder(new Uint8Array(data));
      const enc = encoding.createEncoder();
      const type = decoding.readVarUint(dec);
      if (type === 0) {
        encoding.writeVarUint(enc, 0);
        syncProtocol.readSyncMessage(dec, enc, d.doc, ws);
        if (encoding.length(enc) > 1) send(enc);
      } else if (type === 1) {
        const upd = decoding.readVarUint8Array(dec);
        // Remember which awareness clients this socket owns (first varUint
        // is the count, then clientID/clock/state triples).
        const ad = decoding.createDecoder(upd);
        for (let n = decoding.readVarUint(ad); n > 0; n--) {
          owned.add(decoding.readVarUint(ad));
          decoding.readVarUint(ad);
          decoding.readVarString(ad);
        }
        awarenessProtocol.applyAwarenessUpdate(d.awareness, upd, ws);
      } else if (type === 3 && PEOPLE) {
        encoding.writeVarUint(enc, 1);
        encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(d.awareness, [...d.awareness.getStates().keys()]));
        send(enc);
      }
    });
    // Drop the socket's presence at once (as y-websocket's server does),
    // so a closed tab is not a "peer" for the next 30 s.
    const owned = new Set();
    ws.on('close', () => {
      d.conns.delete(ws);
      if (owned.size) awarenessProtocol.removeAwarenessStates(d.awareness, [...owned], null);
    });
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, 0);
    syncProtocol.writeSyncStep1(enc, d.doc);
    send(enc);
  });
});

server.listen(PORT, '127.0.0.1', () => console.log(`[mock] http://127.0.0.1:${PORT}`));
process.on('SIGTERM', () => process.exit(0));
