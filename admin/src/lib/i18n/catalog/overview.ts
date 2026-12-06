// pt-BR source catalog: overview.

export const messages = {
	title: 'Visão geral',
	eyebrow: 'Servidor',
	subtitle: 'O estado deste lumi-server agora: contas, cofres, conexões e o que pede atenção.',
	live: 'Ao vivo',
	noAnswer: 'Sem resposta',
	refresh: 'Atualizar',
	alerts: {
		dirty: 'O esquema do banco está sujo (versão {version}): uma migração falhou no meio. Corrija antes de qualquer outra ação.',
		pending: {
			one: '{n} migração pendente no banco (versão atual {version}).',
			other: '{n} migrações pendentes no banco (versão atual {version}).'
		},
		pendingUnknown: 'O servidor não conseguiu contar as migrações pendentes (diretório de migrações ausente?).',
		tokenExpires: 'O token “{name}” expira {when}. Crie outro no terminal antes disso.',
		locked: {
			one: '{n} conta bloqueada por senhas erradas.',
			other: '{n} contas bloqueadas por senhas erradas.'
		},
		viewAccounts: 'Ver contas',
		failures: '{n} falhas de login nas últimas 24 h: pode ser alguém tentando adivinhar senhas.',
		viewFailures: 'Ver falhas',
		slowDb: 'O banco está lento: {ms} para uma consulta trivial.'
	},
	hero: {
		uptime: 'No ar há {uptime} · desde {since}',
		people: {
			one: '{n} pessoa',
			other: '{n} pessoas'
		},
		books: {
			one: '{n} cofre',
			other: '{n} cofres'
		},
		notes: {
			one: '{n} nota',
			other: '{n} notas'
		},
		summary: '{people}, {books} e {notes}.',
		crdt: '{bytes} de estado CRDT guardado no banco; {live} agora.',
		liveConnections: {
			one: '{n} conexão ao vivo',
			other: '{n} conexões ao vivo'
		},
		health: 'Saúde',
		db: 'banco {ms}',
		schema: 'esquema v{version}',
		dirty: ' (sujo)'
	},
	stats: {
		users: 'Usuários',
		disabled: {
			one: '{n} desativado',
			other: '{n} desativados'
		},
		lockedCount: {
			one: '{n} bloqueado',
			other: '{n} bloqueados'
		},
		allActive: 'todos ativos',
		sessions: 'Sessões ativas',
		logins24h: '{n} entradas em 24 h',
		failures: 'Falhas de login',
		last24h: 'últimas 24 h',
		vaults: 'Cofres',
		notesHint: '{n} notas',
		crdt: 'Armazenamento CRDT',
		crdtHint: 'snapshots e atualizações Yjs',
		live: 'Conexões ao vivo',
		liveHint: '{ws} editores · {feeds} feeds',
		invites: 'Convites válidos',
		federations: 'Federações ativas'
	},
	top: {
		title: 'Maiores cofres',
		all: 'Todos os cofres',
		unavailable: 'Lista indisponível agora.',
		emptyTitle: 'Nenhum cofre ainda',
		emptyDesc: 'Os cofres aparecem aqui quando alguém criar o primeiro.',
		partial: 'Entre os 200 primeiros cofres por identificador.',
		bytesNotes: '{bytes} · {notes}',
		notes: {
			one: '{n} nota',
			other: '{n} notas'
		}
	},
	recent: {
		title: 'Atividade recente',
		all: 'Auditoria completa',
		unavailable: 'Auditoria indisponível agora.'
	},
	lockedCard: {
		title: 'Contas bloqueadas',
		all: 'Ver todas',
		failures: {
			one: '{n} falha',
			other: '{n} falhas'
		},
		until: '{failures} · até {when}'
	},
	failuresCard: {
		title: 'Últimas falhas de login',
		all: 'Ver todas'
	}
};
