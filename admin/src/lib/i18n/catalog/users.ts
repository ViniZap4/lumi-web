// pt-BR source catalog: users.

export const messages = {
	title: 'Pessoas',
	books: { zero: 'nenhum livro', one: '{n} livro', other: '{n} livros' },
	neverIn: 'nunca entrou',
	subtitle: 'Quem pode entrar neste servidor. Senhas e o conteúdo das notas nunca aparecem aqui.',
	newUser: 'Nova pessoa',
	deleted: 'Conta “{name}” apagada.',
	searchLabel: 'Buscar pessoas',
	searchPlaceholder: 'Buscar por nome',
	filterBy: 'Filtrar por estado',
	filters: {
		all: 'Todas',
		active: 'Ativas',
		locked: 'Bloqueadas',
		disabled: 'Desativadas'
	},
	empty: {
		filteredTitle: 'Ninguém com esse filtro',
		noneTitle: 'Ninguém ainda',
		filteredDesc: 'Mude a busca ou o filtro de estado.',
		noneDesc: 'Crie a primeira conta para alguém começar a usar o lumi.',
		clear: 'Limpar filtros'
	},
	cols: {
		user: 'Pessoa',
		state: 'Estado',
		lastSeen: 'Último acesso',
		sessions: 'Sessões',
		vaults: 'Livros',
		failures: 'Falhas',
		since: 'Desde'
	},
	serverAdmin: 'admin do servidor',
	ownerOf: '{n} como dono',
	pagerLabel: 'Páginas de pessoas',
	create: {
		title: 'Nova pessoa',
		confirm: 'Criar conta',
		username: 'Nome de usuário',
		usernameHint: '3 a 32 de a-z, 0-9, _ e -; sem _ ou - nas pontas.',
		display: 'Nome de exibição',
		optional: '(opcional)',
		note: 'Nenhum consentimento é registrado em nome da pessoa: ela aceita os termos ao entrar.',
		doneTitle: 'Conta criada',
		doneGenerated: 'A conta {name} já pode entrar com esta senha temporária:',
		doneOwn: 'A conta {name} já pode entrar com a senha que você definiu.',
		message: 'Conta “{name}” criada.'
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
			empty: 'Em nenhum grupo.'
		},
		pageTitle: '{name} · Pessoas',
		about: {
			seen: 'Último acesso {when}.',
			login: 'Último login {when}.',
			never: 'Nunca entrou.',
			sessions: { one: '{n} sessão.', other: '{n} sessões.' },
			open: { one: '{n} aberta', other: '{n} abertas' },
			failures: { one: '{n} falha de login seguida.', other: '{n} falhas de login seguidas.' },
			since: 'Conta de {date}.',
			admin: 'Administra o servidor.'
		},
		notFound: 'Pessoa não encontrada: talvez já tenha sido apagada.',
		resetPassword: 'Redefinir senha',
		unlock: 'Desbloquear',
		unlockDialog: {
			title: 'Desbloquear {name}?',
			body: {
				one: 'Zera {n} falha de login. A senha não muda.',
				other: 'Zera {n} falhas de login. A senha não muda.'
			}
		},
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
			body: 'Apagamento definitivo (LGPD): a conta, as sessões e as participações em livros somem, e as linhas de auditoria dele são anonimizadas. Não há como desfazer.',
			ownsHead: '{name} é dono de {vaults}',
			ownsTail: ', que serão apagados junto, com todas as notas, membros e vínculos de federação:',
			vaults: {
				one: '{n} livro',
				other: '{n} livros'
			},
			ackOne: 'Entendo que esse livro será apagado também.',
			ackMany: 'Entendo que esses livros serão apagados também.',
			message: 'Conta “{name}” apagada.',
			refused: '“{name}” é dono de {vaults}. Para apagar, confirme que os livros também serão apagados.'
		},
		disabledBanner: 'Conta desativada {since}: não entra e nenhuma sessão vale.',
		disabledSince: 'desde {date}',
		lockedBanner: 'Bloqueada até {until} depois de {failures} seguidas. Desbloqueie se foi a própria pessoa.',
		wrongPasswords: {
			one: '{n} senha errada',
			other: '{n} senhas erradas'
		},
		sessions: {
			title: 'Sessões',
			openIn: 'Abrir em Sessões',
			emptyTitle: 'Nenhuma sessão ativa',
			emptyDesc: 'A pessoa não está conectada em nenhum aparelho.',
			client: 'Cliente',
			lastUsed: 'Último uso',
			expires: 'Expira',
			actions: 'Ações',
			since: 'desde {date}',
			end: 'Encerrar',
			more: 'Mostrando as 200 mais recentes.'
		},
		vaults: {
			title: 'Livros',
			emptyTitle: 'Sem livros',
			emptyDesc: 'Não é dono nem membro de nenhum livro.',
			vault: 'Livro',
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
			body: 'Zera as falhas e o bloqueio e encerra todas as sessões da pessoa.',
			doneTitle: 'Nova senha de {name}',
			doneBody: 'Senha redefinida. Todas as sessões foram encerradas; passe esta senha temporária para a pessoa:',
			message: 'Senha redefinida. Bloqueio zerado e sessões da pessoa encerradas.'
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
			makeBody: 'A conta passa a entrar neste painel com usuário e senha, com acesso total à administração do servidor: pessoas, livros, tokens e auditoria.',
			madeMessage: 'Agora a conta é administradora do servidor e pode entrar no painel com a senha.',
			removedMessage: 'A conta deixou de ser administradora do servidor; as sessões dela no painel foram encerradas.',
			invalidValue: 'Valor inválido.'
		},
		disableDialog: {
			title: 'Desativar {name}?',
			confirm: 'Desativar',
			body: 'A pessoa não consegue mais entrar e todas as sessões dela são encerradas. Dá para reativar depois.',
			message: 'Conta desativada. As sessões dela foram encerradas.'
		},
		enabledMessage: 'Conta reativada.',
		unlockedMessage: 'Conta desbloqueada: falhas de login zeradas.',
		revoke: {
			title: 'Encerrar a sessão {label}?',
			confirm: 'Encerrar sessão',
			body: 'O aparelho dessa sessão precisa entrar de novo.',
			invalid: 'Sessão inválida.',
			message: 'Sessão encerrada.'
		}
	}
};
