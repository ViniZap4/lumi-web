// pt-BR source catalog: policies (SPEC-ENTERPRISE §12, §13.2, §15.3).

export const messages = {
	title: 'Políticas',
	eyebrow: 'Organização',
	subtitle: 'Como as pessoas entram: criação de contas, senha e duração das sessões de SSO. Ninguém fica trancado do lado de fora: o terminal do servidor sempre devolve o acesso.',
	unavailable: {
		title: 'Este servidor ainda não tem políticas editáveis',
		desc: 'Uma versão mais nova do servidor permite mudar aqui a criação de contas e o login por senha. Até lá vale a configuração do próprio servidor.'
	},
	orgHint: 'Papel de contas novas e retenção da auditoria são da organização:',
	cols: {
		policy: 'Política',
		value: 'Valor',
		actions: 'Ações'
	},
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
			open: 'Aberta: qualquer pessoa com o endereço pode criar conta',
			'invite-only': 'Só por convite'
		},
		password_login: {
			enabled: 'Ligado para todos',
			admin_only: 'Só administradores do servidor',
			disabled: 'Desligado (só SSO)'
		}
	},
	help: {
		registration: 'Vale na hora, sem reiniciar o servidor.',
		registrationEdit: 'Quem tem um convite continua criando conta. Vale na hora.',
		registrationOpen: 'Qualquer pessoa que alcance o endereço deste servidor vai poder criar uma conta, sem convite nem aprovação. Se ele está na internet, isso inclui desconhecidos e robôs. Pede sua senha.',
		passwordLogin: 'Sair de "ligado" só a partir de uma sessão de admin aberta por SSO.',
		passwordLoginEdit: 'Desligar a senha exige que você tenha entrado por SSO e que outra pessoa administradora também tenha SSO. Pede sua senha.'
	},
	change: 'Mudar',
	editTitle: 'Mudar {policy}',
	openSignup: 'Abrir a criação de contas',
	save: 'Salvar',
	invalid: 'Valor inválido.',
	saved: 'Política salva.',
	ssoAdminRequired: 'Recusado: só uma sessão de admin aberta por SSO pode tirar o login por senha, e outra pessoa administradora precisa ter SSO.'
};
