// pt-BR source catalog: overview.

export const messages = {
	title: 'Visão geral',
	noAnswer: 'Sem resposta desde {time}: estes números podem estar velhos.',
	up: 'no ar há {uptime}',
	fresh: {
		title: 'Servidor pronto',
		body: 'Só você está aqui. Crie a primeira conta, ou ligue o login que as pessoas já usam.',
		person: 'Nova pessoa',
		provider: 'Ligar um provedor'
	},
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
		lockedOne: {
			one: 'A conta de {name} está bloqueada depois de {n} senha errada',
			other: 'A conta de {name} está bloqueada depois de {n} senhas erradas'
		},
		lockedMore: { one: 'Mais {n} conta bloqueada', other: 'Mais {n} contas bloqueadas' },
		unlock: 'desbloquear',
		viewAccounts: 'ver contas',
		failures: '{n} falhas de login nas últimas 24 h: pode ser alguém tentando adivinhar senhas.',
		viewFailures: 'ver falhas',
		slowDb: 'O banco está lento: {ms} para uma consulta trivial.'
	},
	people: { one: '{n} pessoa ativa', other: '{n} pessoas ativas' },
	books: { one: '{n} livro', other: '{n} livros' },
	notes: { one: '{n} nota', other: '{n} notas' },
	attention: 'Pede atenção',
	nothing: 'Nada pendente.',
	changes: {
		title: 'Mudanças de acesso',
		all: 'auditoria',
		unavailable: 'Auditoria indisponível agora.',
		empty: 'Nenhuma mudança de acesso registrada.',
		emptyRecent: {
			one: 'Nenhuma mudança de acesso no último registro da auditoria.',
			other: 'Nenhuma mudança de acesso nos últimos {n} registros da auditoria.'
		}
	}
};
