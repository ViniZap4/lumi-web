// pt-BR source catalog: the publishing consent (lib/publish).
import { namespace } from '../core.svelte.ts';

export const messages = {
  whatAll: 'TODAS as notas deste livro, inclusive as que você criar depois,',
  whatFolder: 'todas as notas da pasta “{folder}”, inclusive as que você criar depois,',
  whatFlagged: 'as notas que você marcar com “Publicar”',
  consent: 'O servidor espelho poderá mostrar {what} para qualquer pessoa na internet, sem login e sem identificar quem lê (leitura anônima). O conteúdo publicado deixa de ser privado: qualquer um pode copiá-lo, e revogar depois não apaga cópias que outros já fizeram. ',
  index: 'Buscadores (Google etc.) poderão indexar as páginas.',
  noIndex: 'As páginas pedem aos buscadores que não as indexem.',
};

export default namespace('publish', messages);
