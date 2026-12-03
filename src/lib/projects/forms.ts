// Create flows of the project sheet (Novo projeto / sprint / marco /
// épico / issue): form state → op args, with the planners' own rules
// checked first so the dialog can say what is wrong in pt-BR before a
// round trip (the executor stays the authority). Pure.

export type CreateKind = 'project' | 'sprint' | 'milestone' | 'epic' | 'issue';

export interface CreateForm {
  // project
  path?: string;
  key?: string;
  name?: string;
  owner?: string;
  cadence?: string;
  // sprint
  start?: string;
  end?: string;
  goal?: string;
  capacity?: string;
  // milestone
  due?: string;
  description?: string;
  // epic
  milestone?: string;
  color?: string;
  target?: string;
  // issue
  title?: string;
  est?: string;
  assignee?: string;
  priority?: string;
  labels?: string;
  epic?: string;
  sprint?: string;
}

export const PROJECT_KEY = /^[A-Z][A-Z0-9]{1,9}$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const COLOR = /^(#[0-9a-fA-F]{6}|[1-6]|[a-z][a-z0-9-]{0,31})$/;
const BAD_PATH = /(^|\/)\.\.?(\/|$)|^\/|\\/;

export const CADENCES = ['1w', '2w', '3w', '4w'] as const;

/** A key suggestion from a project name ("Lumi App" → "LA", "Site" → "SITE"). */
export function suggestKey(name: string): string {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  if (!words.length) return '';
  let k = words.length === 1 ? words[0].slice(0, 4) : words.map((w) => w[0]).join('').slice(0, 6);
  if (!/^[A-Z]/.test(k)) k = 'P' + k;
  if (k.length < 2) k = (k + words[0].slice(1, 3)).slice(0, 3);
  return k.slice(0, 10);
}

const t = (s: string | undefined) => (s ?? '').trim();

function num(s: string | undefined): number | undefined | null {
  const v = t(s).replace(',', '.');
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Field → pt-BR error; empty = valid. */
export function validate(kind: CreateKind, f: CreateForm): Record<string, string> {
  const e: Record<string, string> = {};
  const date = (k: keyof CreateForm) => {
    const v = t(f[k]);
    if (v && !ISO.test(v)) e[k] = 'Use uma data AAAA-MM-DD.';
  };
  switch (kind) {
    case 'project':
      if (!t(f.name)) e.name = 'Dê um nome ao projeto.';
      if (!PROJECT_KEY.test(t(f.key))) e.key = 'Chave de 2 a 10 maiúsculas ou dígitos, começando por letra (ex.: APP).';
      if (!t(f.path)) e.path = 'Escolha a pasta do projeto.';
      else if (BAD_PATH.test(t(f.path))) e.path = 'Pasta inválida.';
      if (f.cadence && !(CADENCES as readonly string[]).includes(f.cadence)) e.cadence = 'Cadência de 1 a 4 semanas.';
      break;
    case 'sprint':
      date('start');
      date('end');
      if (!e.start && !e.end && t(f.start) && t(f.end) && t(f.end) < t(f.start)) e.end = 'O fim vem depois do início.';
      if (num(f.capacity) === null) e.capacity = 'Capacidade é um número.';
      break;
    case 'milestone':
      if (!t(f.name)) e.name = 'Dê um nome ao marco.';
      date('due');
      break;
    case 'epic':
      if (!t(f.name)) e.name = 'Dê um nome ao épico.';
      date('start');
      date('target');
      if (!e.start && !e.target && t(f.start) && t(f.target) && t(f.target) < t(f.start)) e.target = 'O alvo vem depois do início.';
      if (t(f.color) && !COLOR.test(t(f.color))) e.color = 'Cor #rrggbb, 1–6 ou um tom.';
      break;
    case 'issue':
      if (!t(f.title)) e.title = 'Dê um título à issue.';
      if (num(f.est) === null) e.est = 'Estimativa é um número.';
      date('due');
      break;
  }
  return e;
}

/** The op args of a valid form (empty fields omitted). */
export function argsOf(kind: CreateKind, f: CreateForm, project: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const put = (k: string, v: unknown) => {
    if (v !== undefined && v !== null && v !== '') out[k] = v;
  };
  switch (kind) {
    case 'project':
      put('path', t(f.path).replace(/^\/+|\/+$/g, ''));
      put('key', t(f.key));
      put('name', t(f.name));
      put('owner', t(f.owner).replace(/^@/, ''));
      put('cadence', f.cadence);
      return out;
    case 'sprint':
      put('project', project);
      put('start', t(f.start));
      put('end', t(f.end));
      put('name', t(f.name));
      put('goal', t(f.goal));
      put('capacity', num(f.capacity) ?? undefined);
      return out;
    case 'milestone':
      put('project', project);
      put('name', t(f.name));
      put('due', t(f.due));
      put('goal', t(f.goal));
      put('description', t(f.description));
      return out;
    case 'epic':
      put('project', project);
      put('name', t(f.name));
      put('milestone', t(f.milestone));
      put('owner', t(f.owner).replace(/^@/, ''));
      put('color', t(f.color));
      put('start', t(f.start));
      put('target', t(f.target));
      put('description', t(f.description));
      return out;
    case 'issue': {
      put('project', project);
      put('title', t(f.title));
      put('est', num(f.est) ?? undefined);
      put('assignee', t(f.assignee).replace(/^@/, ''));
      put('due', t(f.due));
      put('priority', t(f.priority));
      const labels = t(f.labels)
        .split(',')
        .map((x) => x.trim().replace(/^#/, ''))
        .filter(Boolean);
      if (labels.length) out.labels = labels;
      put('epic', t(f.epic));
      put('milestone', t(f.milestone));
      put('sprint', t(f.sprint));
      return out;
    }
  }
}
