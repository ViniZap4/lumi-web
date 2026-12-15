// pt-BR labels of the per-type icons (SPEC-NAVEGACAO §6); a separate
// catalog so the shell does not carry them (they name an icon for screen
// readers and tooltips only).
import { namespace } from '../core.svelte.ts';

export const messages = {
  icon: {
    note: 'Nota',
    'note.daily': 'Nota do dia',
    'note.template': 'Modelo',
    folder: 'Pasta',
    book: 'Livro',
    'book.bound': 'Livro com servidor',
    'book.mirror': 'Espelho',
    project: 'Projeto',
    'project.overview': 'Visão geral',
    'issue.epic': 'Épico',
    'issue.feature': 'Funcionalidade',
    'issue.task': 'Tarefa',
    'issue.bug': 'Bug',
    'issue.chore': 'Manutenção',
    'issue.unknown': 'Tipo desconhecido',
    'issue.hotfix': 'Hotfix',
    'issue.test': 'Teste',
    'issue.docs': 'Documentação',
    'folder.star': 'Pasta com estrela',
    'folder.archive': 'Pasta de arquivo',
    'folder.inbox': 'Pasta de entrada',
    'folder.people': 'Pasta de pessoas',
    'folder.code': 'Pasta de código',
    'folder.media': 'Pasta de mídia',
    'folder.journal': 'Pasta de diário',
    'folder.lock': 'Pasta restrita',
    cycle: 'Ciclo',
    release: 'Versão',
    canvas: 'Canvas',
    board: 'Quadro',
    'view.table': 'Tabela',
    'view.calendar': 'Calendário',
    sheet: 'Planilha',
    slides: 'Slides',
    'attachment.image': 'Imagem',
    'attachment.pdf': 'PDF',
    'attachment.audio': 'Áudio',
    'attachment.video': 'Vídeo',
    'attachment.archive': 'Arquivo compactado',
    'attachment.other': 'Anexo',
    'link.external': 'Link externo',
    'link.note': 'Link para nota',
  },
};

export default namespace('navicons', messages);
