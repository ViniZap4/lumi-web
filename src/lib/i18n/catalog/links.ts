// pt-BR source catalog: links, the links dialog and copy-link actions.
import { namespace } from '../core.svelte.ts';

export const messages = {
  copied: 'Link copiado',
  clipboardUnavailable: 'Área de transferência indisponível',
  skip: {
    missing: 'nota não encontrada',
    ambiguous: 'ambíguo (várias notas com este nome)',
    unsupported: 'não dá para escrever como link',
  },
  dialog: {
    convertTitle: 'Converter wikilinks em links markdown',
    scopeBook: 'Livro todo · {title}',
    scopeNote: 'Nota · {title}',
    links: {
      one: '{n} link',
      other: '{n} links',
    },
    becomes: {
      one: 'vira',
      other: 'viram',
    },
    sample: '[Título](<caminho.md>)',
    inNotes: 'em',
    hintBook: 'Caminho explícito: abre sempre a mesma nota, em qualquer leitor de markdown. Uma única alteração (Desfazer no aviso).',
    hintNote: 'Caminho explícito: abre sempre a mesma nota, em qualquer leitor de markdown. Uma única alteração (u desfaz).',
    none: 'Nenhum wikilink para converter.',
    noneSafe: 'Nenhum wikilink para converter com segurança.',
    skipped: {
      one: '{n} link fica como está',
      other: '{n} links ficam como estão',
    },
    line: 'linha {n}',
    moveTitle: 'Atualizar {links} em {notes}',
    moveHint: 'Os links que apontam para esta nota (e os dela, se mudou de pasta) são reescritos junto com a mudança, numa única alteração que dá para desfazer.',
    rewrite: 'Atualizar os links',
    convert: 'Converter',
    moveAndUpdate: 'Mover e atualizar',
    moveOnly: 'Só mover',
    moveAllTitle: 'Só mover não dá aqui',
    moveAllOld: 'Este servidor não consegue manter as imagens e os links da própria nota sem atualizar também os das outras.',
    moveAllAsk: 'Dá para mover e atualizar {links} em {notes}, ou cancelar.',
  },
  convert: {
    unsupported: 'Este servidor ainda não tem o conversor de links (atualize o lumi-server).',
    emptyResponse: 'resposta vazia do servidor',
    opFailed: 'A operação falhou.',
    moveFailed: 'Não foi possível mover.',
    readOnly: 'Livro somente leitura: nada a converter.',
    openNote: 'Abra uma nota para converter os links dela.',
    markdownOnly: 'Só notas markdown têm wikilinks para converter.',
    bookOffline: 'Sem conexão: o livro todo só converte online.',
    readFailed: 'Não foi possível ler os links.',
    alreadyExplicit: 'já é um link explícito',
    notConverted: 'Link não convertido: {why}.',
    book: 'livro',
    none: 'Nenhum link para converter.',
    converted: {
      one: '{n} link convertido',
      other: '{n} links convertidos',
    },
    doneInNotes: '{links} em {notes}',
    withUndo: '{text} (u desfaz)',
    failed: 'Não foi possível converter os links.',
    readNoteFailed: 'Não foi possível ler a nota.',
    notFound: 'Link não encontrado no texto da nota.',
    pointsTo: 'Link agora aponta para {path}',
    moveNoteFailed: 'Não foi possível mover a nota.',
  },
  move: {
    moved: {
      one: 'Nota movida',
      other: '{n} notas movidas',
    },
    updated: {
      one: '{n} link atualizado',
      other: '{n} links atualizados',
    },
    left: {
      one: '{n} link em {notes} ainda aponta para o caminho antigo',
      other: '{n} links em {notes} ainda apontam para o caminho antigo',
    },
    partly: '{done} de {total} notas movidas. {why}',
    broken: 'A mudança parou no meio. {why}',
    leftFailed: 'Links das notas que não foram movidas podem apontar para o lugar antigo.',
    unknown: 'O servidor não confirmou a mudança: ela pode ter sido feita. Confira antes de repetir.',
    stale: 'Uma das notas não está mais onde a lista mostrava. A lista foi atualizada: confira e tente de novo.',
    tooMany: 'São {n} notas, e o limite é mover {max} de uma vez. Mova em partes menores.',
    waiting: {
      one: 'O servidor pediu uma pausa: a mudança continua em {n} segundo.',
      other: 'O servidor pediu uma pausa: a mudança continua em {n} segundos.',
    },
  },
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
