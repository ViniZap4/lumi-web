// pt-BR source catalog: the part of `books` the app shell needs at first paint (the rest stays in `books`, in lazy chunks).
// focused book, the full-screen books list and the books store).
import { namespace } from '../core.svelte.ts';

export const messages = {
  banner: {
    dedupe: 'Este livro também está em {others}. Ele sincroniza por {bound}.',
    added: { one: '{n} livro adicionado de {server}', other: '{n} livros adicionados de {server}' },
  },
};

export default namespace('booksShell', messages);
