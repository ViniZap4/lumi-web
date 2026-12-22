// pt-BR source catalog: keys (legend, `?` help, palette, hint mode, filter bar, inline confirm).

export const messages = {
	cmd: {
		'cursor.down': 'descer',
		'cursor.up': 'subir',
		'cursor.top': 'início',
		'cursor.bottom': 'fim',
		'scroll.page': 'página',
		'explorer.filter': 'filtrar',
		'explorer.match.next': 'próximo resultado',
		'explorer.match.prev': 'resultado anterior',
		'admin.row.open': 'abrir',
		'admin.back': 'voltar',
		'admin.rail.focus': 'foco no menu',
		'admin.content.focus': 'foco no conteúdo',
		'palette.open': 'comandos',
		'cmdline.open': 'comandos',
		'hints.start': 'dicas',
		'help.open': 'ajuda',
		'settings.open': 'aparência e conta',
		'admin.goto': 'ir para',
		'admin.row.delete': 'desativar, apagar ou revogar',
		'admin.row.reset': 'redefinir senha, mudar papel ou ressincronizar',
		'admin.row.enable': 'reativar ou retomar',
		'admin.row.unlock': 'desbloquear',
		'admin.row.copy': 'copiar o id',
		'admin.audit.export': 'exportar CSV',
		'admin.tab.prev': 'aba anterior',
		'admin.tab.next': 'próxima aba',
		'admin.page.add': 'adicionar',
		'admin.page.more': 'mais ações da página'
	},
	groups: {
		move: 'Mover',
		open: 'Abrir e voltar',
		go: 'Ir para',
		row: 'Na linha ou na página',
		global: 'Em qualquer tela'
	},
	legend: {
		label: 'Atalhos de teclado',
		move: 'mover',
		open: 'abrir',
		filter: 'filtrar',
		tabs: 'abas',
		go: 'ir para',
		hints: 'dicas',
		palette: 'comandos',
		help: 'ajuda',
		panes: 'menu',
		modeFilter: 'Filtro',
		modeCommands: 'Comandos',
		modeConfirm: 'Confirmar',
		modeHints: 'Dicas',
		back: 'voltar',
		confirm: 'confirmar',
		cancel: 'cancelar',
		hintMode: 'dicas: digite as letras',
		hintCancel: 'cancelar'
	},
	help: {
		title: 'Atalhos',
		subtitle: 'Só aparecem as teclas desta tela.',
		close: 'Fechar',
		danger: 'Ações que mudam algo sempre pedem confirmação: a tecla só abre o aviso.'
	},
	palette: {
		title: 'Comandos',
		placeholder: 'Digite um comando…',
		empty: 'Nenhum comando.',
		unavailable: 'não se aplica a esta tela',
		list: 'Comandos disponíveis'
	},
	hints: {
		none: 'Nada para marcar nesta tela.',
		label: 'Dicas de teclado'
	},
	filter: {
		label: 'Filtrar linhas',
		placeholder: 'Filtrar…',
		count: '{shown} de {total}',
		none: 'Nenhuma linha combina.'
	},
	confirm: {
		title: 'Confirmar: {action}?',
		subject: 'Alvo: {subject}',
		yes: 'Confirmar',
		no: 'Cancelar',
		keys: 'y confirma · n cancela',
		typed: 'Para liberar, digite'
	},
	notice: {
		none: 'Nada para “{action}” aqui.',
		copied: 'Id copiado.',
		copyFailed: 'Não deu para copiar o id.',
		oneTab: 'Esta área tem uma página só.',
		pickRow: 'A linha saiu. Escolha outra com j ou k.',
		rowGone: 'A linha saiu. Era a última desta tela.',
		noRows: 'Esta tela não tem linhas.'
	}
};
