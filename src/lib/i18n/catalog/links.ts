// pt-BR source catalog: links, the links dialog and copy-link actions.
import { namespace } from '../core.svelte.ts';

export const messages = {
  copied: 'Link copiado',
  clipboardUnavailable: 'Área de transferência indisponível',
  copy: {
    unnamed: 'Esta nota ainda não tem nome para o link',
    noHeading: 'Nenhum título no cursor nem acima dele',
    noBlock: 'Nenhum bloco no cursor',
    readOnly: 'Este livro é somente leitura: não dá para criar o ^id do bloco.',
  },
  embed: {
    open: 'abrir',
    missing: 'não encontrado: {target}',
  },
  ambiguousTitle: 'Ambíguo: {n} notas com este nome — converter em link explícito',
};

export default namespace('links', messages);
