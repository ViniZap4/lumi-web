// pt-BR source catalog: shared words, dates and relative times.
import { namespace } from '../core.svelte.ts';

export const messages = {
  language: {
    title: 'Idioma / Language',
    desc: 'Automático segue o idioma do navegador: português para pt, inglês para os demais. Muda na hora.',
    auto: 'Automático',
    ptBR: 'Português (Brasil)',
    en: 'English',
  },
  action: {
    cancel: 'Cancelar',
    close: 'Fechar',
    save: 'Salvar',
    open: 'Abrir',
    delete: 'Apagar',
    retry: 'Tentar de novo',
    confirm: 'Confirmar',
    undo: 'Desfazer',
    back: 'Voltar',
    create: 'Criar',
    rename: 'Renomear',
    copy: 'Copiar',
  },
  reltime: {
    now: 'agora',
    minutes: 'há {n} min',
    hours: 'há {n} h',
    yesterday: 'ontem',
    days: 'há {n} dias',
  },
  date: {
    /** Date chips (lib/date-chips.ts). */
    today: 'hoje',
    tomorrow: 'amanhã',
    yesterday: 'ontem',
    /** Recurrence chips: a rule as words (`🔁 every week` → "toda semana"). */
    repeat: { day: 'todo dia', week: 'toda semana', month: 'todo mês', year: 'todo ano', weekday: 'dias úteis', every: 'a cada {n} {unit}', units: { day: 'dias', week: 'semanas', month: 'meses', year: 'anos' }, whenDone: '{rule} após concluir' },
    monthsShort: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
    monthsLong: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
    weekdaysLong: ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'],
    weekdaysShort: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'],
    /** "12 nov" */
    dayMonth: '{d} {month}',
    /** "12 nov 2025" */
    dayMonthYear: '{d} {month} {y}',
    /** "12 de novembro" */
    dayMonthLong: '{d} de {month}',
    /** "quarta-feira, 3 de dezembro de 2026" */
    fullDate: '{weekday}, {d} de {month} de {y}',
    /** "novembro 2026" */
    monthYear: '{month} {y}',
  },
  count: {
    notes: { one: '{n} nota', other: '{n} notas' },
    books: { one: '{n} livro', other: '{n} livros' },
    items: { one: '{n} item', other: '{n} itens' },
  },
};

export default namespace('common', messages);
