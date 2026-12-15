// pt-BR source catalog: providers (SPEC-ENTERPRISE §9, §15.3; wave E2).

export const messages = {
	title: 'Provedores de identidade',
	eyebrow: 'Organização',
	subtitle: 'Entrar com OIDC (Entra, Google, Keycloak, authentik) ou GitHub. Contas se ligam por emissor e sujeito; segredos nunca aparecem aqui.',
	unavailable: {
		title: 'Este servidor ainda não tem SSO',
		desc: 'Os provedores de identidade chegam com a onda E2 do servidor. Atualize o lumi-server para configurar o login único.'
	},
	empty: {
		title: 'Nenhum provedor',
		desc: 'Sem provedores, todo mundo entra com usuário e senha.'
	},
	cols: {
		name: 'Provedor',
		kind: 'Tipo',
		issuer: 'Emissor',
		secret: 'Segredo',
		state: 'Estado',
		actions: 'Ações'
	},
	secretSet: 'definido',
	secretUnset: 'não definido',
	on: 'Ligado',
	off: 'Desligado',
	enable: 'Ligar',
	disable: 'Desligar',
	delete: 'Apagar',
	enableTitle: 'Ligar {name}?',
	enableBody: 'As pessoas passam a poder entrar por este provedor. Pede sua senha.',
	disableTitle: 'Desligar {name}?',
	disableBody: 'Todas as sessões abertas por este provedor terminam, inclusive as derivadas (TUI, aparelhos). Contas que só entram por ele ficam sem acesso. Pede sua senha.',
	deleteTitle: 'Apagar o provedor {name}?',
	deleteBody: 'Apaga a configuração, os mapeamentos e os vínculos de identidade. As sessões dele terminam. Pede sua senha.',
	typeError: 'O identificador digitado não confere.',
	invalid: 'Provedor inválido.',
	enabledMsg: '{name} ligado.',
	disabledMsg: '{name} desligado; as sessões dele terminaram.',
	deletedMsg: 'Provedor {name} apagado.',
	note: 'Criar, editar, mapear grupos e "Testar login" ficam no terminal por enquanto (lumi-server); este painel liga, desliga e apaga.'
};
