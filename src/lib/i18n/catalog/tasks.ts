// pt-BR source catalog: task statuses (SPEC-PROJECTS §2), the status
// picker and the status mark.
import { namespace } from '../core.svelte.ts';

export const messages = {
  /** Display names of the default registry, by symbol (lib/ops/status.ts
   *  keeps the pt-BR names as data; a book's custom names are shown as written). */
  statusNames: {
    ' ': 'A fazer',
    x: 'Feito',
    '/': 'Em andamento',
    '-': 'Cancelado',
    '>': 'Adiado',
    '<': 'Agendado',
    '!': 'Importante',
    '?': 'Dúvida',
    '*': 'Destaque',
    '"': 'Citação',
    i: 'Info',
    b: 'Marcador',
    I: 'Ideia',
    p: 'Prós',
    c: 'Contras',
    l: 'Local',
  },
  /** Modifier names (`[x!]`): capitalised for the picker, lower case inline. */
  modifiers: { '!': 'Importante', '?': 'Dúvida', '*': 'Destaque' },
  modifiersLower: { '!': 'importante', '?': 'dúvida', '*': 'destaque' },
  picker: {
    label: 'Status da tarefa',
    status: 'Status',
    modifier: 'Modificador',
    noModifier: 'Sem modificador',
    remove: '{name} (remover)',
  },
  inProgress: 'em andamento',
  icons: {
    circle: 'Círculo', check: 'Visto', half: 'Meio', cancel: 'Cancelar', forward: 'Avançar', calendar: 'Calendário',
    alert: 'Alerta', question: 'Pergunta', star: 'Estrela', quote: 'Aspas', info: 'Info', bookmark: 'Marcador',
    idea: 'Ideia', 'thumbs-up': 'Positivo', 'thumbs-down': 'Negativo', pin: 'Local',
  },
  tones: {
    muted: 'Neutro', primary: 'Primária', accent: 'Destaque', success: 'Sucesso', warning: 'Atenção', danger: 'Perigo', info: 'Informação', secondary: 'Secundária',
  },
};

export default namespace('tasks', messages);
