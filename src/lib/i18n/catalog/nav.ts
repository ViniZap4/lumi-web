// pt-BR source catalog: navigation history, hint mode, the side panel,
// new windows and per-type icon labels (SPEC-NAVEGACAO).
import { namespace } from '../core.svelte.ts';

export const messages = {
  history: {
    back: 'Voltar',
    forward: 'Avançar',
    backTitle: 'Voltar (Ctrl-o)',
    forwardTitle: 'Avançar (Ctrl-i)',
    list: 'Histórico deste painel',
    start: 'início do histórico',
    end: 'fim do histórico',
    stale: 'Nota removida ou sem acesso',
    empty: 'Sem histórico neste painel',
  },
  hints: {
    legend: 'dicas · Esc cancela',
    status: 'Modo de dicas: digite o rótulo para ativar, Esc cancela.',
    notice: 'f agora é dicas · Ctrl-f desce',
  },
  panel: {
    label: 'Painel lateral',
    close: 'Fechar painel',
    flip: 'Trocar de lado',
    openFull: 'Abrir em tela cheia',
    open: 'Abrir no painel',
    noIssue: 'Nenhuma issue selecionada',
    gone: 'A issue do painel foi removida',
    hint: 'Tab alterna o foco · Esc fecha · Enter abre em tela cheia',
  },
  window: {
    new: 'Nova aba',
    newTitle: 'Nova janela (nova aba do navegador)',
    openNote: 'Abrir nota em nova aba',
    blocked: 'O navegador bloqueou a nova aba',
  },
  display: {
    list: 'Lista',
    board: 'Quadro',
    tree: 'Árvore',
    label: 'Exibição',
    issues: 'Issues',
    roadmap: 'Roadmap',
    status: 'Issues · {display}',
  },
  cmd: {
    back: 'Voltar no histórico do painel',
    forward: 'Avançar no histórico do painel',
    hints: 'Modo de dicas',
    hintsSplit: 'Modo de dicas (abrir ao lado)',
    newWindow: 'Nova janela (nova aba)',
    openNoteWindow: 'Abrir nota em nova aba',
    panelToggle: 'Abrir no painel',
    panelLeft: 'Painel à esquerda',
    panelRight: 'Painel à direita',
    display: 'Alternar exibição das issues',
  },
};

export default namespace('nav', messages);
