// pt-BR source catalog: users.

export const messages = {
	title: 'Usuários',
	eyebrow: 'Contas',
	subtitle: 'Quem pode entrar neste servidor. Senhas e o conteúdo das notas nunca aparecem aqui.',
	newUser: 'Novo usuário',
	deleted: 'Usuário “{name}” apagado.',
	searchLabel: 'Buscar usuários',
	searchPlaceholder: 'Buscar por nome de usuário ou de exibição',
	filterBy: 'Filtrar por estado',
	filters: {
		all: 'Todos',
		active: 'Ativos',
		locked: 'Bloqueados',
		disabled: 'Desativados'
	},
	empty: {
		filteredTitle: 'Ninguém com esse filtro',
		noneTitle: 'Nenhum usuário ainda',
		filteredDesc: 'Mude a busca ou o filtro de estado.',
		noneDesc: 'Crie o primeiro usuário para alguém começar a usar o lumi.',
		clear: 'Limpar filtros'
	},
	cols: {
		user: 'Usuário',
		state: 'Estado',
		lastSeen: 'Último acesso',
		sessions: 'Sessões',
		vaults: 'Cofres',
		failures: 'Falhas',
		since: 'Desde'
	},
	serverAdmin: 'admin do servidor',
	ownerOf: '{n} como dono',
	pagerLabel: 'Páginas de usuários',
	create: {
		title: 'Novo usuário',
		confirm: 'Criar usuário',
		username: 'Nome de usuário',
		usernameHint: '3 a 32 de a-z, 0-9, _ e -; sem _ ou - nas pontas.',
		display: 'Nome de exibição',
		optional: '(opcional)',
		note: 'Nenhum consentimento é registrado em nome da pessoa: ela aceita os termos ao entrar.',
		doneTitle: 'Usuário criado',
		doneGenerated: 'A conta {name} já pode entrar com esta senha temporária:',
		doneOwn: 'A conta {name} já pode entrar com a senha que você definiu.',
		message: 'Usuário “{name}” criado.'
	},
	detail: {
		mfa: {
			open: 'Redefinir segundo fator',
			title: 'Redefinir o segundo fator de {name}?',
			confirm: 'Redefinir segundo fator',
			body: 'Apaga os fatores (app autenticador, chaves de acesso, códigos de recuperação), encerra todas as sessões e avisa a pessoa no próximo login. Pede sua senha.',
			typeLabel: 'Para confirmar, digite o nome de usuário',
			typeError: 'O nome digitado não confere.',
			unavailable: 'Este servidor ainda não tem segundo fator (MFA).',
			message: 'Segundo fator de {name} redefinido; as sessões dele foram encerradas.'
		},
		groups: {
			title: 'Grupos',
			access: 'Ver o acesso desta conta',
			empty: 'Em nenhum grupo.'
		},
		crumbs: 'Trilha',
		pageTitle: '{name} · Usuários',
		createdOn: 'conta criada em {date}',
		notFound: 'Usuário não encontrado: talvez já tenha sido apagado.',
		resetPassword: 'Redefinir senha',
		unlock: 'Desbloquear',
		removeAdmin: 'Tirar admin do servidor',
		makeAdmin: 'Tornar admin do servidor',
		endSessions: 'Encerrar sessões',
		enable: 'Reativar',
		disable: 'Desativar',
		delete: {
			title: 'Apagar {name}?',
			confirm: 'Apagar para sempre',
			typeLabel: 'Para confirmar, digite o nome de usuário',
			typeError: 'Digite o nome de usuário exatamente para confirmar.',
			body: 'Apagamento definitivo (LGPD): a conta, as sessões e as participações em cofres somem, e as linhas de auditoria dele são anonimizadas. Não há como desfazer.',
			ownsHead: '{name} é dono de {vaults}',
			ownsTail: ', que serão apagados junto, com todas as notas, membros e vínculos de federação:',
			vaults: {
				one: '{n} cofre',
				other: '{n} cofres'
			},
			ackOne: 'Entendo que esse cofre será apagado também.',
			ackMany: 'Entendo que esses cofres serão apagados também.',
			message: 'Usuário “{name}” apagado.',
			refused: '“{name}” é dono de {vaults}. Para apagar, confirme que os cofres também serão apagados.'
		},
		disabledBanner: 'Conta desativada {since}: não entra e nenhuma sessão vale.',
		disabledSince: 'desde {date}',
		lockedBanner: 'Bloqueada até {until} depois de {failures} seguidas. Desbloqueie se foi a própria pessoa.',
		wrongPasswords: {
			one: '{n} senha errada',
			other: '{n} senhas erradas'
		},
		facts: {
			lastSeen: 'Último acesso',
			lastLogin: 'Última entrada',
			sessions: 'Sessões ativas',
			vaults: 'Cofres',
			ownerOf: 'dono de {n}',
			failures: 'Falhas seguidas',
			serverAdmin: 'Admin do servidor',
			yes: 'sim',
			no: 'não'
		},
		sessions: {
			title: 'Sessões',
			openIn: 'Abrir em Sessões',
			emptyTitle: 'Nenhuma sessão ativa',
			emptyDesc: 'A pessoa não está conectada em nenhum aparelho.',
			session: 'Sessão',
			client: 'Cliente',
			lastUsed: 'Último uso',
			expires: 'Expira',
			actions: 'Ações',
			since: 'desde {date}',
			end: 'Encerrar',
			more: 'Mostrando as 200 mais recentes.'
		},
		vaults: {
			title: 'Cofres',
			emptyTitle: 'Sem cofres',
			emptyDesc: 'Não é dono nem membro de nenhum cofre.',
			vault: 'Cofre',
			role: 'Papel',
			notes: 'Notas',
			crdt: 'CRDT',
			owner: 'dono',
			member: 'membro'
		},
		activity: {
			title: 'Atividade',
			openIn: 'Auditoria desta conta',
			unavailable: 'Auditoria indisponível agora.',
			empty: 'Nada registrado para esta conta.'
		},
		password: {
			title: 'Redefinir a senha de {name}',
			confirm: 'Redefinir senha',
			body: 'Zera as falhas e o bloqueio e encerra todas as sessões do usuário.',
			doneTitle: 'Nova senha de {name}',
			doneBody: 'Senha redefinida. Todas as sessões foram encerradas; passe esta senha temporária para a pessoa:',
			message: 'Senha redefinida. Bloqueio zerado e sessões do usuário encerradas.'
		},
		logout: {
			title: 'Encerrar as sessões de {name}?',
			confirm: 'Encerrar todas',
			body: '{sessions}: cada aparelho precisa entrar de novo. A senha não muda.',
			sessions: {
				one: '{n} sessão ativa é encerrada',
				other: '{n} sessões ativas são encerradas'
			},
			message: {
				one: '{n} sessão encerrada.',
				other: '{n} sessões encerradas.'
			}
		},
		admin: {
			removeTitle: 'Tirar {name} dos administradores do servidor?',
			makeTitle: 'Tornar {name} administrador do servidor?',
			removeConfirm: 'Tirar admin',
			makeConfirm: 'Tornar admin',
			removeBody: 'A conta deixa de entrar neste painel com a senha e as sessões dela aqui são encerradas. O servidor recusa se for o último administrador ativo.',
			makeBody: 'A conta passa a entrar neste painel com usuário e senha, com acesso total à administração do servidor: usuários, cofres, tokens e auditoria.',
			madeMessage: 'Agora a conta é administradora do servidor e pode entrar no painel com a senha.',
			removedMessage: 'A conta deixou de ser administradora do servidor; as sessões dela no painel foram encerradas.',
			invalidValue: 'Valor inválido.'
		},
		disableDialog: {
			title: 'Desativar {name}?',
			confirm: 'Desativar',
			body: 'O usuário não consegue mais entrar e todas as sessões dele são encerradas. Dá para reativar depois.',
			message: 'Usuário desativado. As sessões dele foram encerradas.'
		},
		enabledMessage: 'Usuário reativado.',
		unlockedMessage: 'Usuário desbloqueado: falhas de login zeradas.',
		revoke: {
			title: 'Encerrar a sessão {label}?',
			confirm: 'Encerrar sessão',
			body: 'O aparelho dessa sessão precisa entrar de novo.',
			invalid: 'Sessão inválida.',
			message: 'Sessão encerrada.'
		}
	}
};
