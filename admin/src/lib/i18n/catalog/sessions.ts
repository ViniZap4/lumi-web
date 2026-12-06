// pt-BR source catalog: sessions.

export const messages = {
	title: 'Sessões',
	eyebrow: 'Contas',
	subtitle: 'Sessões de usuário não expiradas, mais novas primeiro. O id é o hash do token: identifica, mas não autentica.',
	showAll: 'Mostrar todas',
	onlyOf: 'Só as sessões de {name}.',
	emptyTitle: 'Nenhuma sessão ativa',
	emptyDesc: 'Ninguém está conectado agora.',
	cols: {
		user: 'Usuário',
		session: 'Sessão',
		client: 'Cliente',
		created: 'Criada',
		lastUsed: 'Último uso',
		expires: 'Expira',
		actions: 'Ações'
	},
	clients: { web: 'web', tui: 'terminal', apple: 'app Apple', cli: 'linha de comando' },
	end: 'Encerrar',
	pagerLabel: 'Páginas de sessões',
	dialog: {
		title: 'Encerrar a sessão de {name}?',
		confirm: 'Encerrar sessão',
		body: 'O aparelho dessa sessão ({id}) precisa entrar de novo. Para encerrar todas de uma vez, use a página do usuário.'
	}
};
