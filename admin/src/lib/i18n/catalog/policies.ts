// pt-BR source catalog: policies (SPEC-ENTERPRISE §12, §13.2, §15.3).

export const messages = {
	title: 'Políticas',
	eyebrow: 'Organização',
	subtitle: 'Como as pessoas entram: senha, segundo fator e duração das sessões de SSO. Ninguém fica trancado do lado de fora: o terminal do servidor sempre devolve o acesso.',
	unavailable: {
		title: 'Este servidor ainda não tem políticas editáveis',
		desc: 'As políticas de login e de segundo fator chegam com as ondas E2 e E4 do servidor. Até lá valem os padrões: senha ligada, segundo fator opcional.'
	},
	orgHint: 'Papel de contas novas e retenção da auditoria são da organização:',
	cols: {
		policy: 'Política',
		value: 'Valor',
		actions: 'Ações'
	},
	keys: {
		passwordLogin: 'Login por senha',
		mfa: 'Segundo fator (MFA)',
		ssoTtl: 'Duração das sessões de SSO',
		defaultRole: 'Papel de contas novas',
		retention: 'Retenção da auditoria'
	},
	values: {
		password_login: {
			enabled: 'Ligado para todos',
			admin_only: 'Só administradores do servidor',
			disabled: 'Desligado (só SSO)'
		},
		mfa: {
			off: 'Nunca obrigatório',
			optional: 'Opcional',
			required: 'Obrigatório para todos',
			required_for_admins: 'Obrigatório para administradores'
		}
	},
	help: {
		passwordLogin: 'Sair de "ligado" só a partir de uma sessão de admin aberta por SSO.',
		mfa: 'Quem ainda não tem fator entra numa sessão só para cadastrar, nunca é recusado.',
		passwordLoginEdit: 'Desligar a senha exige que você tenha entrado por SSO e que outra pessoa administradora também tenha SSO. Pede sua senha.',
		mfaEdit: 'Quem não tem fator cadastra no próximo login. Pede sua senha.'
	},
	change: 'Mudar',
	editTitle: 'Mudar {policy}',
	save: 'Salvar',
	invalid: 'Valor inválido.',
	saved: 'Política salva.',
	ssoAdminRequired: 'Recusado: só uma sessão de admin aberta por SSO pode tirar o login por senha, e outra pessoa administradora precisa ter SSO.'
};
