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
		'admin.rail.toggle': 'abrir ou recolher o menu',
		'settings.open': 'aparência e idioma',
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
		find: 'Ir e achar',
		act: 'Agir na linha ou na página',
		go: 'Ir para uma página',
		panel: 'Painel'
	},
	legend: {
		label: 'Atalhos de teclado',
		move: 'mover',
		open: 'abrir',
		close: 'fechar',
		search: 'buscar',
		back: 'voltar',
		choose: 'escolher',
		next: 'continuar',
		toPage: 'voltar à página',
		leave: 'sair do campo',
		palette: 'comandos',
		help: 'todas as teclas',
		modeFilter: 'Filtro',
		modeMenu: 'Menu',
		modeCommands: 'Comandos',
		modeConfirm: 'Confirmar',
		modeHints: 'Dicas',
		confirm: 'confirmar',
		cancel: 'cancelar',
		hintMode: 'dicas: digite as letras',
		hintCancel: 'cancelar'
	},
	help: {
		title: 'Atalhos',
		subtitle: 'Só aparecem as teclas desta tela.',
		close: 'Fechar',
		lines: {
			rows: 'linha abaixo, acima',
			ends: 'topo e fim',
			page: 'página abaixo, acima',
			panes: 'à esquerda, à direita: menu, lista, página',
			tabs: 'página anterior, próxima da área',
			open: 'abrir a linha',
			back: 'fechar ou voltar',
			filter: 'buscar',
			matches: 'próximo resultado, anterior',
			palette: 'comandos',
			hints: 'dicas: clicar, focar',
			add: 'adicionar',
			more: 'mais ações',
			reset: 'papel, senha ou ressincronizar',
			enable: 'desbloquear, reativar ou mudar',
			delete: 'desativar, remover ou apagar',
			copy: 'copiar o id',
			export: 'exportar a auditoria',
			settings: 'aparência e idioma',
			rail: 'abrir ou recolher o menu',
			help: 'esta ajuda'
		},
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
