// pt-BR source catalog: accounts, books and book tabs in the settings
// search (views/settings/Places). Lazy with it.
import { namespace } from '../core.svelte.ts';

export const messages = {
  sections: 'Seções',
  books: 'Em cada livro',
  ai: 'Tokens de agentes e consentimentos',
  accounts: 'Contas, sessões e verificação em duas etapas',
  account: 'Conta de {name} em {server}',
  expired: 'Entrar de novo na conta de {name} em {server}',
  book: 'Configurações do livro de @{user} em {server}',
  tab: 'Aba do livro {book}, de @{user} em {server}',
  more: {
    one: 'Mais {n} resultado. Escreva mais uma palavra para chegar nele.',
    other: 'Mais {n} resultados. Escreva mais uma palavra para chegar neles.',
  },
};

export default namespace('settingsFind', messages);
