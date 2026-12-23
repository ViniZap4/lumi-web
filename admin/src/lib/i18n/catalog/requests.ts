// pt-BR source catalog: requests (people who signed in with a provider and have no account here).

export const messages = {
	title: 'Pedidos de acesso',
	subtitle: 'Quem entrou por um provedor e ainda não tem conta aqui.',
	unavailable: { title: 'Este servidor ainda não guarda pedidos', desc: 'Atualize o lumi-server para ver quem tentou entrar por um provedor.' },
	states: { pending: 'Pendentes', linking: 'Esperando confirmação', blocked: 'Bloqueados' },
	filterBy: 'Situação',
	provider: 'Provedor',
	allProviders: 'Todos os provedores',
	searchLabel: 'Buscar pedidos',
	searchPlaceholder: 'Nome, e-mail ou domínio',
	empty: {
		pending: 'Ninguém esperando. Quem tentar entrar por um provedor sem ter conta aparece aqui.',
		linking: 'Nenhuma ligação esperando a confirmação da pessoa.',
		blocked: 'Ninguém bloqueado.',
		search: 'Nenhum pedido com essa busca.'
	},
	clear: 'Limpar a busca',
	pager: 'Páginas dos pedidos',
	noName: 'Sem nome',
	unverified: 'não verificado',
	tries: { one: '{n} tentativa', other: '{n} tentativas' },
	last: 'última {when}',
	waitingFor: 'esperando a confirmação de {user}',
	until: 'até {date}',
	facts: {
		email: 'E-mail',
		domain: 'Domínio',
		provider: 'Provedor',
		subject: 'Identificador no provedor',
		subjectEnds: 'termina em {last}',
		first: 'Primeira tentativa',
		last: 'Última tentativa',
		none: 'o provedor não informou'
	},
	unverifiedNote: 'O provedor não garante este e-mail. Confirme com a pessoa por outro meio antes de aceitar.',
	do: { create: 'Criar conta', link: 'Ligar a um usuário', block: 'Bloquear', unblock: 'Desbloquear', forget: 'Esquecer', close: 'Fechar' },
	create: {
		title: 'Criar conta para {who}',
		username: 'Nome de usuário',
		usernameHint: 'Sugerido a partir do que o provedor informou.',
		groups: 'Entra nos grupos',
		groupsHint: 'Como membro comum. Pôr em grupos pede que você tenha entrado no painel com usuário e senha.',
		effect: 'A conta nasce ativa e já ligada a este login. A pessoa entra sozinha na próxima tentativa.',
		message: 'Conta {name} criada.'
	},
	link: {
		title: 'Ligar {who} a um usuário',
		who: 'Usuário',
		same: 'mesmo e-mail',
		someone: 'Outra pessoa',
		search: 'Buscar usuário',
		searchHint: 'Pelo nome ou pelo nome de usuário.',
		pick: 'Escolha um usuário.',
		effects: {
			confirm: '{user} precisa confirmar em 7 dias, na própria conta: Configurações, Contas, Logins externos.',
			someone: 'A pessoa escolhida',
			sessions: 'As sessões abertas dessa conta terminam agora. Ela entra de novo com a senha para confirmar.',
			until: 'Até lá, este login continua sem entrar.'
		},
		done: '{user} precisa confirmar até {date}, em Configurações, Contas, Logins externos. Avise a pessoa.',
		see: 'Ver o que espera confirmação'
	},
	blockDialog: {
		title: 'Bloquear {who}?',
		refused: 'As próximas tentativas são recusadas e não voltam para esta lista.',
		wins: 'O bloqueio vale mais que qualquer regra por domínio.',
		message: 'Pedido bloqueado.'
	},
	unblockDialog: { title: 'Desbloquear {who}?', body: 'O pedido volta para os pendentes. Ninguém entra até você aceitar.', message: 'Pedido desbloqueado.' },
	forgetDialog: {
		title: 'Esquecer o pedido de {who}?',
		body: 'Nome, e-mail e tentativas são apagados. Se a pessoa tentar de novo, um pedido novo aparece.',
		blocked: 'O bloqueio também some: uma nova tentativa volta para os pendentes, ou cria a conta se uma regra permitir.',
		message: 'Pedido esquecido.'
	},
	waiting: { one: '{n} pedido de acesso esperando a sua decisão', other: '{n} pedidos de acesso esperando a sua decisão' },
	see: 'Ver pedidos',
	errors: {
		gone: 'Este pedido não existe mais: alguém já decidiu, ou a pessoa já entrou. Recarregue a página.',
		request_not_pending: 'Este pedido já não está pendente: alguém decidiu antes. Recarregue a página.',
		provider_disabled: 'O provedor deste pedido está desligado. Ligue-o em Provedores antes de aceitar.',
		username_taken: 'Esse nome de usuário já está em uso. Escolha outro.',
		username_reserved: 'Esse nome de usuário é reservado. Escolha outro.',
		username_exhausted: 'Não sobrou um nome livre parecido com o sugerido. Digite outro.',
		username_invalid: 'Nome de usuário inválido: use letras minúsculas, números, ponto, _ e -, até 32 caracteres.',
		identity_in_use: 'Este login já está ligado a uma conta.',
		server_admin_links_itself: 'Esta pessoa administra o servidor. Por segurança, só ela mesma liga um login externo à própria conta.',
		user_has_identity: 'Esta pessoa já tem um login deste provedor ligado à conta.',
		user_disabled: 'A conta dessa pessoa está desativada. Reative-a antes de ligar.',
		unknown_user: 'Essa pessoa não existe mais. Escolha outra.',
		unknown_group: 'Um dos grupos não existe mais. Recarregue a página e escolha de novo.',
		conflict: 'O servidor recusou porque algo mudou. Recarregue a página e tente de novo.',
		invalid: 'O servidor recusou os dados. Confira e tente de novo.'
	}
};
