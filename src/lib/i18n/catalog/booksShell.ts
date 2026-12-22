// pt-BR source catalog: the part of `books` the app shell needs at first paint (the rest stays in `books`, in lazy chunks).
// focused book, the full-screen books list and the books store).
import { SERVER_LOCKED } from '../../fixed-server.ts';
import { namespace } from '../core.svelte.ts';

export const messages = {
  banner: {
    dedupe: SERVER_LOCKED ? 'Este livro está em mais de uma conta deste aparelho. Ele sincroniza por {bound}.' : 'Este livro também está em {others}. Ele sincroniza por {bound}.',
    added: SERVER_LOCKED ? { one: '{n} livro adicionado', other: '{n} livros adicionados' } : { one: '{n} livro adicionado de {server}', other: '{n} livros adicionados de {server}' },
  },
};

export default namespace('booksShell', messages);
