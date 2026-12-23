// pt-BR source catalog: what is wrong with a path typed in the explorer's
// prompt bar (lib/fileops-plan.ts, lazy with it).
import { namespace } from '../core.svelte.ts';

export const messages = {
  path: {
    empty: 'caminho vazio',
    tooLong: 'caminho longo demais',
    control: 'caracteres de controle e barras invertidas (backslash) não são permitidos',
    dot: '“{seg}”: nomes não podem começar com ponto',
    spaces: '“{seg}”: nomes não podem começar nem terminar com espaços',
    typeName: 'digite um nome (termine com / para uma pasta)',
    isRoot: 'isso dá na raiz do livro',
    noteName: 'a nota precisa de um nome',
    boardCanvas: 'um quadro é uma nota markdown: tire o .canvas',
    typeNewName: 'digite um novo nome',
    canvasExt: 'um canvas mantém a extensão .canvas',
    typeFolderName: 'digite um novo nome de pasta',
    folderInside: 'uma pasta não pode ir para dentro de si mesma',
  },
};

export default namespace('explorerPath', messages);
