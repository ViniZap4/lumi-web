// pt-BR source catalog: the quiet note (docs/SPEC-QUADRO-VIVO.md §10.5,
// §11.1): the properties line and grid, the conversation line, sheet and
// composer, shared by the panel and the whole note.
import { namespace } from '../core.svelte.ts';

export const messages = {
  props: {
    line: 'Propriedades (Espaço v p)',
    due: 'vence {d}',
    overdue: 'venceu {d}',
    target: 'alvo {d}',
    start: 'início {d}',
    late: { one: '{n} atrasada', other: '{n} atrasadas' },
    add: '+ propriedade',
    more: { one: '+{n} propriedade', other: '+{n} propriedades' },
    path: 'Caminho',
    subissues: 'Sub-issues',
    close: 'Fechar propriedades (Esc)',
    readOnly: 'Livro somente leitura: as propriedades não podem ser editadas.',
    failed: 'Não foi possível salvar a propriedade.',
  },
  conv: {
    open: { one: '{n} conversa', other: '{n} conversas' },
    resolved: { one: '{n} resolvida', other: '{n} resolvidas' },
    pending: { one: '{n} pendente', other: '{n} pendentes' },
    draft: 'rascunho',
    last: '@{author} {when}',
    lastAgent: '@{author} (agente) {when}',
    unread: 'novidade desde a última visita',
    hint: 'comentar · C',
    title: 'Conversas (Espaço v c)',
  },
  sheet: {
    title: 'Conversas',
    back: '‹ Conversas',
    close: 'Fechar conversas (Esc)',
    raw: 'ver no arquivo',
    threads: 'ver conversas',
    empty: 'Nenhuma conversa ainda · C para comentar',
    readOnly: 'Somente leitura: as conversas não podem ser respondidas aqui.',
    replies: '↳ {n} · {when}',
    reply: 'responder',
    resolve: 'resolver',
    reopen: 'reabrir',
    agent: 'agente',
    unverified: 'não verificado',
    unverifiedTitle: 'O cabeçalho não confere com o registro do servidor',
    edited: 'editado',
    pending: 'pendente',
    removedRoot: 'resposta a um comentário removido',
  },
  composer: {
    newThread: 'nova conversa · como @{user}',
    replying: 'respondendo a @{author}',
    toNew: 'Virar nova conversa',
    placeholder: 'Comentar em markdown… ({send} envia)',
    keys: '{send} envia · @ menciona · Esc guarda',
    send: 'Enviar',
    members: 'Membros do livro',
  },
  keys: {
    mode: 'conversas',
    composerMode: 'comentário',
    open: 'abrir',
    back: 'voltar',
  },
  flow: {
    title: 'Mover (x)',
  },
};

export default namespace('quiet', messages);
