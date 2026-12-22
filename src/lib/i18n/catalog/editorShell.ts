// pt-BR source catalog: the part of `editor` the app shell needs at first paint (the rest stays in `editor`, in lazy chunks).
import { SERVER_LOCKED } from '../../fixed-server.ts';
import { namespace } from '../core.svelte.ts';

export const messages = {
  sourcePlusPreview: 'Modo fonte + prévia',
  offlineSave: 'Offline: suas edições ficam guardadas aqui e sincronizam quando a conexão voltar.',
  headless: {
    noAccount: 'Nenhuma conta deste aparelho está ligada a este livro.',
    signIn: SERVER_LOCKED ? 'Entre como {server} para editar.' : 'Entre em {server} para editar.',
    sessionExpired: 'sessão expirada',
    noteChanged: 'A nota mudou: tente de novo.',
    readOnly: 'Somente leitura: você não pode alterar esta nota.',
    noLive: 'Sem conexão com o editor ao vivo — tente de novo.',
    uninitialised: 'Abra a nota no editor para inicializar a edição ao vivo.',
    withheld: 'O servidor não mostra mais esta nota. O que está guardado neste aparelho fica, sem abrir, até ele mostrar de novo.',
    taskGone: 'Tarefa não encontrada (a nota mudou?).',
    taskUnchanged: 'A tarefa não foi alterada.',
    tableChanged: 'A tabela mudou: tente de novo.',
  },
  table: {
    rowAbove: 'Linha acima',
    rowBelow: 'Linha abaixo',
    rowDuplicate: 'Duplicar linha',
    rowUp: 'Mover linha para cima',
    rowDown: 'Mover linha para baixo',
    rowDelete: 'Apagar linha',
    colLeft: 'Coluna à esquerda',
    colRight: 'Coluna à direita',
    colMoveLeft: 'Mover coluna para a esquerda',
    colMoveRight: 'Mover coluna para a direita',
    colDelete: 'Apagar coluna',
    alignLeft: 'Alinhar à esquerda',
    alignCenter: 'Centralizar',
    alignRight: 'Alinhar à direita',
    sortAsc: 'Ordenar A→Z',
    sortDesc: 'Ordenar Z→A',
    format: 'Formatar tabela',
    cellHeader: 'Célula do cabeçalho, coluna {col}',
    cell: 'Célula linha {row}, coluna {col}',
    handleTitle: 'Linha e coluna',
    handleLabel: 'Ações da linha e da coluna',
    menu: 'Tabela',
    groupRow: 'Linha',
    groupCol: 'Coluna',
    editSource: 'Editar o código',
  },
};

export default namespace('editorShell', messages);
