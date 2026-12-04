// pt-BR source catalog: the anonymous public reader (/p/:slug).
import { namespace } from '../core.svelte.ts';

export const messages = {
  badge: 'Leitura pública · somente leitura',
  loading: 'Carregando…',
  notesLabel: 'Notas publicadas',
  empty: 'Nenhuma nota publicada.',
  pick: 'Escolha uma nota.',
  loadFailed: 'Não foi possível carregar.',
  error: {
    notFound: 'Livro ou nota não encontrado.',
    gone: 'Este livro não é mais público.',
    rateLimitedRetry: 'Muitas leituras seguidas. Tente de novo em {s} s.',
    rateLimited: 'Muitas leituras seguidas. Aguarde um pouco.',
    network: 'Não foi possível falar com o servidor.',
    status: 'O servidor respondeu {status}.',
  },
};

export default namespace('publicReader', messages);
