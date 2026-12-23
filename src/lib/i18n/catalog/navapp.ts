// pt-BR: history of the app-level screens (Início, books, settings;
// SPEC-NAVEGACAO §1) and the legend's hint chip.
import { namespace } from '../core.svelte.ts';

export const messages = {
  title: {
    home: 'Início',
    books: 'Livros',
    settings: 'Ajustes',
    book: 'Livro',
  },
  hints: 'dicas',
  body: {
    readOnly: 'Este livro é somente leitura.',
    connecting: 'Conectando… o texto abre para edição em instantes.',
  },
  windowBlocked: 'O navegador bloqueou a nova aba',
};

export default namespace('navapp', messages);
