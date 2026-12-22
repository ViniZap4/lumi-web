// pt-BR source catalog: an account's page in the settings, and that of a
// book not open yet (views/settings/EntryPage). Lazy with it.
import { namespace } from '../core.svelte.ts';
import { SERVER_LOCKED } from '../../fixed-server.ts';

export const messages = {
  account: SERVER_LOCKED ? '{name}.' : '{name} em {server}.',
  accountNow: SERVER_LOCKED ? '{name}, a conta atual.' : '{name} em {server}, a conta atual.',
  bookOf: SERVER_LOCKED ? 'Livro de @{user}.' : 'Livro de @{user} em {server}.',
  signIn: 'Entrar de novo',
  signInDesc: 'A sessão expirou. Nada do que está neste aparelho se perdeu.',
  signInBook: 'A sessão desta conta expirou. Entre para ver as configurações deste livro.',
  openBook: 'Abrir as configurações deste livro',
  openBookDesc: 'O livro abre por baixo. Esc volta para onde você estava.',
  switchTo: 'Trocar para esta conta',
  switchDesc: 'Abre o último livro dela.',
  signOut: 'Sair da conta…',
  signOutDesc: 'Na lista de contas, x sai. Só neste navegador.',
  books: 'Livros desta conta',
  noBooks: 'Nenhum livro desta conta neste aparelho.',
};

export default namespace('settingsEntry', messages);
