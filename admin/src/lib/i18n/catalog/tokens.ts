// pt-BR source catalog: tokens.

export const messages = {
	title: 'Tokens e sessões de administração',
	subtitle: 'Quem pode usar este painel e a API de admin: tokens criados no terminal e sessões abertas com usuário e senha. Aqui dá para ver o uso e revogar.',
	pageTitle: 'Tokens',
	list: 'Quem tem acesso',
	emptyTitle: 'Nenhum token',
	cols: {
		name: 'Nome',
		state: 'Estado',
		lastUsed: 'Último uso',
		expires: 'Expira',
		created: 'Criado',
		actions: 'Ações'
	},
	session: 'sessão',
	token: 'token',
	thisPanel: 'este painel',
	revoke: 'Revogar',
	pagerLabel: 'Páginas de tokens',
	create: {
		title: 'Criar ou trocar um token',
		body: 'Tokens são criados {strong}: a API lista e revoga, mas nunca cria, então um token vazado não gera outros. No servidor de casa (ZimaOS):',
		strong: 'só no terminal',
		cmd: 'docker compose -p lumi-prod exec server /lumi-server token create <nome> [--ttl 30d]',
		hint: 'O token sai uma única vez no stdout. Validade padrão de 30 dias (de 1 minuto a 1 ano; {a}, {b} ou {c}). Para trocar: crie o novo, entre com ele e revogue o antigo aqui.'
	},
	dialog: {
		sessionTitle: 'Encerrar a sessão de {label}?',
		tokenTitle: 'Revogar o token {name}?',
		endConfirm: 'Encerrar',
		revokeConfirm: 'Revogar',
		typeSession: 'Para confirmar, digite o nome de usuário',
		typeToken: 'Para confirmar, digite o nome do token',
		current: 'É o acesso que o painel está usando: você sai logo em seguida.',
		sessionBody: 'Quem entrou com essa conta sai do painel na próxima ação. A conta continua podendo entrar de novo.',
		tokenBody: 'Scripts e painéis que usam esse token deixam de funcionar na próxima chamada. Não há como desfazer.'
	},
	action: {
		invalid: 'Token inválido.',
		notFound: 'Token não encontrado na primeira página da lista.',
		typeSession: 'Digite o nome de usuário da sessão exatamente para confirmar.',
		typeToken: 'Digite o nome do token exatamente para confirmar.',
		sessionDone: 'Sessão de “{label}” encerrada.',
		tokenDone: 'Token “{label}” revogado.'
	}
};
