// pt-BR source catalog: federations.

export const messages = {
	title: 'Federações',
	subtitle: 'Vínculos de livros deste servidor com outros servidores lumi. O papel é o deste servidor: origem guarda o livro, seguidor espelha.',
	showAll: 'Mostrar todas',
	activeNote: { one: '{n} vínculo ativo nesta página.', other: '{n} vínculos ativos nesta página.' },
	pendingNote: '“Pendentes” conta as mudanças de controle que o seguidor ainda não confirmou.',
	emptyTitle: 'Nenhum vínculo de federação',
	emptyDesc: 'Quando um livro for federado com outro servidor, o vínculo aparece aqui.',
	roles: {
		home: 'origem',
		follower: 'seguidor'
	},
	modes: { replica: 'réplica', mirror: 'espelho' },
	filterBy: 'Filtrar por modo',
	filterAll: 'Todos',
	paused: 'pausado',
	cols: {
		mode: 'Modo',
		lag: 'Atraso',
		contact: 'Último contato',
		vault: 'Livro',
		peer: 'Par',
		role: 'Papel',
		state: 'Estado',
		acked: 'Seq. confirmada',
		pending: 'Pendentes',
		jurisdiction: 'Jurisdição',
		created: 'Criado',
		actions: 'Ações'
	},
	revoke: 'Revogar',
	pause: 'Pausar',
	resume: 'Retomar',
	resync: 'Ressincronizar',
	notActive: 'O vínculo não está ativo (ou não está conectado): nada mudou.',
	resumeMessage: 'Vínculo retomado.',
	lagSeq: '{n} atrás',
	pendingDeletes: { one: '{n} exclusão pendente', other: '{n} exclusões pendentes' },
	pendingSince: 'a mais antiga: {when}',
	backfill: 'carga inicial {synced}/{total}',
	violations: { one: '{n} violação em 24 h', other: '{n} violações em 24 h' },
	divergent: { one: '{n} divergência em 24 h', other: '{n} divergências em 24 h' },
	promoted: 'promovido',
	pauseDialog: {
		title: 'Pausar o vínculo de {slug}?',
		confirm: 'Pausar',
		body: 'O seguidor deixa de discar e a origem derruba a sessão aberta. Nada é apagado e dá para retomar a qualquer hora.',
		message: 'Vínculo pausado.'
	},
	resyncDialog: {
		title: 'Ressincronizar {slug}?',
		confirm: 'Ressincronizar',
		body: 'O espelho esquece até onde chegou e refaz a passada completa com a origem. Pode levar um tempo e usar rede; o conteúdo local é conferido, não perdido.',
		message: 'Ressincronização iniciada.',
		conflict: 'Só dá para ressincronizar um espelho conectado, com o servidor no ar.'
	},
	pagerLabel: 'Páginas de federações',
	dialog: {
		title: 'Revogar a federação de {slug}?',
		confirm: 'Revogar',
		typeLabel: 'Para confirmar, digite o identificador do livro',
		bodyHead: 'O vínculo com',
		bodyTail: 'para de sincronizar. O livro local fica; o registro do vínculo continua, como revogado. Não há como reativar: seria preciso federar de novo.',
		invalid: 'Vínculo inválido.',
		notFound: 'Vínculo não encontrado: talvez já tenha sido revogado.',
		typeError: 'Digite o identificador do livro exatamente para confirmar.',
		message: 'Federação do livro “{slug}” com {peer} revogada.'
	}
};
