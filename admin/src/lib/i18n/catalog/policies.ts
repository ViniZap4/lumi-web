// pt-BR source catalog: policies (SPEC-ENTERPRISE §12, §13.2, §15.3).

export const messages = {
	title: 'Políticas',
	subtitle: 'Como as pessoas entram e quanto tempo ficam. O terminal do servidor sempre devolve o acesso.',
	unavailable: {
		title: 'Este servidor ainda não tem políticas editáveis',
		desc: 'Uma versão mais nova do servidor permite mudar aqui a criação de contas e o login por senha. Até lá vale a configuração do próprio servidor.'
	},
	server: 'Todo o servidor',
	inOrg: 'mudar em Organização',
	now: 'agora',
	source: {
		panel: 'Definido no painel',
		env: 'Da configuração do servidor'
	},
	keys: {
		registration: 'Criação de contas',
		passwordLogin: 'Login por senha',
		ssoTtl: 'Duração das sessões de SSO',
		defaultRole: 'Papel de contas novas',
		retention: 'Retenção da auditoria'
	},
	values: {
		registration: {
			open: 'Aberta',
			'invite-only': 'Só por convite'
		},
		password_login: {
			enabled: 'Ligado para todos',
			admin_only: 'Só administradores do servidor',
			disabled: 'Desligado (só SSO)'
		}
	},
	about: {
		registration: {
			open: 'Qualquer pessoa com o endereço cria uma conta.',
			'invite-only': 'Só entra quem recebeu um convite, ou quem a administração criar aqui.'
		},
		password_login: {
			enabled: 'Usuário e senha valem para todos, ao lado do SSO.',
			admin_only: 'Os outros entram só por SSO.',
			disabled: 'Todos entram só por SSO.'
		}
	},
	help: {
		registration: 'Quem pode criar uma conta neste servidor. Vale na hora, sem reiniciar.',
		registrationIsOpen: 'Qualquer pessoa com o endereço pode criar conta.',
		passwordLogin: 'Para desligar, entre por SSO e tenha outra pessoa administradora com SSO.',
		ssoTtl: 'Vem da configuração do servidor.',
		defaultRole: 'Não muda quem já entrou.',
		retention: 'Linhas mais antigas saem na próxima limpeza.'
	},
	effects: {
		opening: {
			exposed: 'Qualquer pessoa que alcance o endereço deste servidor vai poder criar uma conta, sem convite nem aprovação.',
			internet: 'Se ele está na internet, isso inclui desconhecidos e robôs.',
			password: 'Pede sua senha.'
		},
		closing: {
			invites: 'Quem tem um convite continua criando conta.',
			now: 'Vale na hora.'
		},
		adminOnly: 'Só administradores do servidor continuam entrando com senha; os outros, só por SSO.',
		passwordOff: {
			who: 'Quem não tem SSO deixa de entrar.',
			sso: 'Você precisa ter entrado por SSO, e outra pessoa administradora também precisa ter SSO.',
			password: 'Pede sua senha.'
		},
		passwordOn: {
			who: 'Todos voltam a poder entrar com senha.',
			password: 'Pode pedir sua senha.'
		}
	},
	change: 'Mudar',
	close: 'Fechar',
	editTitle: 'Mudar {policy}',
	openSignup: 'Abrir a criação de contas',
	save: 'Salvar',
	invalid: 'Valor inválido.',
	saved: 'Política salva.',
	ssoAdminRequired: 'Recusado: só uma sessão de admin aberta por SSO pode tirar o login por senha, e outra pessoa administradora precisa ter SSO.'
};
