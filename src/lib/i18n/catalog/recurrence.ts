// pt-BR source catalog: the recurrence rule editor (docs/SPEC-QUADRO-VIVO.md §9.3).
import { namespace } from '../core.svelte.ts';

export const messages = {
  title: 'Repetir',
  presets: {
    day: 'Todo dia',
    weekday: 'Dias úteis',
    weekdays: 'Toda semana em…',
    interval: 'A cada N…',
    month: 'Todo mês',
    monthDay: 'Todo mês no dia…',
    year: 'Todo ano',
    none: 'Não repetir',
  },
  every: 'A cada',
  units: {
    day: { one: 'dia', other: 'dias' },
    week: { one: 'semana', other: 'semanas' },
    month: { one: 'mês', other: 'meses' },
    year: { one: 'ano', other: 'anos' },
  },
  weekdaysShort: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'],
  weekdaysLong: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'],
  monthDay: 'Dia do mês',
  monthDayNote: 'repete no dia do prazo',
  whenDone: 'A partir da conclusão',
  preview: 'Próximas: {dates}',
  previewNone: 'Sem próximas datas',
  previewClear: 'A tarefa deixa de repetir',
  dueToday: 'Sem prazo: o prazo vira hoje',
  pickDays: 'Escolha ao menos um dia',
  write: 'Aplicar',
  cancel: 'Cancelar',
  legend: {
    move: 'preset',
    open: 'opções',
    digits: 'N',
    toggle: 'dia',
    done: 'conclusão',
    write: 'aplicar',
    cancel: 'cancelar',
  },
};

export default namespace('recurrence', messages);
