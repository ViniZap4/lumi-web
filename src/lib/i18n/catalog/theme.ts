// pt-BR source catalog: the theme picker. The names of the themes come from
// the shared catalogue, in both languages (lib/themes/catalogue.ts).
import { namespace } from '../core.svelte.ts';

export const messages = {
  title: 'Temas',
  close: 'Fechar',
  mode: 'Modo',
  modes: { auto: 'Automático (sistema)', dark: 'Escuro', light: 'Claro' },
  dark: 'Tema escuro',
  light: 'Tema claro',
  inactive: '— não está ativo no modo atual',
  darkList: 'Temas escuros',
  lightList: 'Temas claros',
  filter: 'Filtrar temas',
  none: 'Nenhum tema encontrado.',
  found: { one: '{n} tema encontrado.', other: '{n} temas encontrados.' },
  missing: '{id} não está neste aparelho.',
  /** html */
  footer: '<kbd>/</kbd> filtrar · <kbd>j</kbd><kbd>k</kbd> mover · <kbd>⏎</kbd> aplicar · <kbd>Esc</kbd> fecha — as mudanças valem na hora',
};

export default namespace('theme', messages);
