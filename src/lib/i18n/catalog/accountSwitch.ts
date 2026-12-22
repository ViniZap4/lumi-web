// pt-BR source catalog: the account switcher (LUMI-363). Lazy with it; the
// strings the book shell itself holds (palette, status bar) are in books.ts.
import { namespace } from '../core.svelte.ts';

export const messages = {
  legend: 'trocar de conta',
  chip: 'Conta: {account}. Trocar de conta (Space u)',
  chipExpired: 'Sessão expirada',
  unsent: 'edições a enviar',
  current: 'atual',
  expired: 'sessão expirada',
  noBook: 'sem livro ainda',
  bookless: '{account} ainda não tem livro neste aparelho.',
  title: 'Trocar de conta',
  filter: 'digite para achar',
  onServer: { one: '{n} conta neste servidor', other: '{n} contas neste servidor' },
  add: 'Adicionar conta',
  manage: 'Gerenciar contas',
  none: 'Nenhuma conta com esse nome',
  move: 'mover',
  go: 'trocar',
  signOut: 'sair da conta',
  back: 'voltar',
  now: 'Agora em {account}.',
  nowQueued: 'Agora em {account}. As edições de {from} seguem na fila.',
  askOut: 'Sair de {account} neste navegador?',
  outWipes: 'Os livros desta conta saem da lista e as cópias offline são apagadas.',
  outOthers: 'As outras contas não mudam.',
  outUnsent: { one: '{n} nota tem texto que não chegou ao servidor. Ele é baixado antes de sair.', other: '{n} notas têm texto que não chegou ao servidor. Ele é baixado antes de sair.' },
  outUnchecked: 'Não deu para ler as cópias guardadas neste aparelho: pode haver mais texto que não chegou ao servidor.',
  outWithheld: { one: '{n} nota que o servidor não mostra mais tem texto que não foi enviado. Ele não pode ser baixado e é apagado ao sair.', other: '{n} notas que o servidor não mostra mais têm texto que não foi enviado. Ele não pode ser baixado e é apagado ao sair.' },
  out: 'Sair',
  outDownload: 'Baixar e sair',
};

export default namespace('accountSwitch', messages);
