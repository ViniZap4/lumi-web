// pt-BR source catalog: vim settings validation and .vimrc diagnostics
// (lib/editor-settings.ts, lib/vimrc.ts). Small on purpose: these
// modules load with the editor settings store, in the shell.
import { namespace } from '../core.svelte.ts';

export const messages = {
  escape: {
    tooShort: 'Use pelo menos 2 caracteres (por exemplo, jk).',
    tooLong: 'Use no máximo 4 caracteres.',
    spaces: 'Espaços não são permitidos.',
    notation: 'Notação de teclas (<…>) não é permitida aqui.',
    printable: 'Só caracteres imprimíveis.',
  },
  vimrc: {
    unknownKey: 'tecla desconhecida <{key}>',
    tooLarge: 'o vimrc tem mais de {kb} KB; só os primeiros {kb} KB são lidos',
    control: 'caracteres de controle não são permitidos',
    continuation: 'continuações de linha (\\) não são suportadas',
    tooManyMaps: 'mais de {n} mapeamentos; ignorado',
    expr: 'mapeamentos <expr> avaliam código e não são suportados',
    missingRhs: '{cmd}: falta o lado direito',
    listing: '{cmd}: listar mapeamentos não é suportado aqui',
    emptyKey: '{cmd}: tecla vazia',
    tooLong: 'mapeamento longo demais (máx. {lhs} teclas à esquerda, {rhs} à direita)',
    aliasMode: 'apelidos de comando ex (:Nome) precisam de map/noremap simples, não de um map de modo',
    aliasWord: 'o apelido de comando ex precisa ser uma palavra, por exemplo map :W :write',
    missingKey: '{cmd}: falta a tecla',
    noMapping: 'não há mapeamento de {keys} acima; teclas nativas não podem ser removidas',
    letOnly: 'só `let mapleader` / `let maplocalleader` são suportados (variáveis nunca são avaliadas)',
    leaderValue: '{name} precisa ser uma tecla entre aspas, por exemplo " " ou ","',
    setMissing: 'set: falta a opção',
    ignored: 'ignorado: o lumi cuida da sintaxe e das cores',
    script: '`{cmd}` não é suportado: este vimrc nunca roda scripts nem plugins',
    unknownCommand: 'comando desconhecido `{cmd}`',
    optionUnsupported: 'a opção `{name}` não é suportada',
    numberRange: '{name} precisa ser um número de 1 a 16',
    softtabstop: 'softtabstop aceito (o recuo segue o shiftwidth)',
    plusEq: '`{tok}`: += / -= / ^= não são suportados',
    toggle: '`{tok}`: alternar (! / inv) não é suportado; use a forma simples ou no…',
    tokIgnored: '`{tok}` ignorado',
    needsValue: '{name} precisa de um valor, por exemplo {name}=4',
    alwaysOn: '{opt} está sempre ligado neste editor',
    cannotOff: '{opt} não pode ser desligado neste editor',
  },
};

export default namespace('vim', messages);
