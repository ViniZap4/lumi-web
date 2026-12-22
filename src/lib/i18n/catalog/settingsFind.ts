// pt-BR source catalog: accounts, books and book tabs in the settings
// search (views/settings/Places). Lazy with it.
import { namespace } from '../core.svelte.ts';
import { SERVER_LOCKED } from '../../fixed-server.ts';

export const messages = {
  sections: 'Seções',
  books: 'Em cada livro',
  ai: 'Tokens de agentes e consentimentos',
  accounts: 'Contas, sessões e verificação em duas etapas',
  account: SERVER_LOCKED ? 'Conta de {name}' : 'Conta de {name} em {server}',
  expired: SERVER_LOCKED ? 'Entrar de novo na conta de {name}' : 'Entrar de novo na conta de {name} em {server}',
  book: SERVER_LOCKED ? 'Configurações do livro de @{user}' : 'Configurações do livro de @{user} em {server}',
  tab: SERVER_LOCKED ? 'Aba do livro {book}, de @{user}' : 'Aba do livro {book}, de @{user} em {server}',
  more: {
    one: 'Mais {n} resultado. Escreva mais uma palavra para chegar nele.',
    other: 'Mais {n} resultados. Escreva mais uma palavra para chegar neles.',
  },
};

export default namespace('settingsFind', messages);
