// pt-BR source catalog: the theme picker. Theme names are proper names
// and stay as they are.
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
  /** html */
  footer: '<kbd>j</kbd><kbd>k</kbd> mover · <kbd>⏎</kbd> aplicar · <kbd>Esc</kbd> fecha — as mudanças valem na hora',
};

export default namespace('theme', messages);
