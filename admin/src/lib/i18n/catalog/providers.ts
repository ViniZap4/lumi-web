// pt-BR source catalog: providers (SPEC-ENTERPRISE §9, §10.4, §15.3). Console steps name a menu only when it is stable;
// otherwise they say the goal.

export const messages = {
	title: 'Provedores de identidade',
	subtitle: 'As pessoas entram com a conta que já usam: Microsoft, Google, Keycloak, Authentik, GitHub ou outro provedor OIDC.',
	unavailable: {
		title: 'Este servidor ainda não tem SSO',
		desc: 'Atualize o lumi-server para configurar o login único.'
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
	list: 'Configurados',
	services: 'Serviços',
	secretSet: 'salvo',
	secretUnset: 'não salvo',
	secretUnreadable: 'ilegível',
	on: 'Ligado',
	off: 'Desligado',
	enable: 'Ligar',
	disable: 'Desligar',
	delete: 'Apagar',
	enableTitle: 'Ligar {name}?',
	enableBody: 'O botão "Entrar com {name}" aparece na tela de entrada na hora.',
	disableTitle: 'Desligar {name}?',
	disableBody: 'Todas as sessões abertas por este provedor terminam, inclusive as derivadas (TUI, aparelhos). Contas que só entram por ele ficam sem acesso.',
	deleteTitle: 'Apagar o provedor {name}?',
	deleteBody: 'Apaga a configuração, os mapeamentos e os vínculos de identidade. As sessões dele terminam. Para voltar, cada pessoa liga a conta de novo.',
	onlySignIn: {
		one: '{n} conta só entra por este provedor.',
		other: '{n} contas só entram por este provedor.'
	},
	typeError: 'O identificador digitado não confere.',
	invalid: 'Esse provedor não existe mais.',
	enabledMsg: '{name} ligado.',
	disabledMsg: '{name} desligado; as sessões dele terminaram.',
	deletedMsg: 'Provedor {name} apagado.',
	add: 'Adicionar provedor',
	addTitle: 'Adicionar provedor',
	addSubtitle: 'Qual serviço guarda as contas das pessoas?',
	addAs: 'Adicionar {name}',
	step1: 'Passo 1 de 2. O provedor é salvo desligado; o endereço de retorno e o teste vêm no passo seguinte.',
	presets: {
		microsoft: { name: 'Microsoft', desc: 'Entra ID (Microsoft 365), por diretório' },
		google: { name: 'Google', desc: 'Google Workspace, por domínio' },
		keycloak: { name: 'Keycloak', desc: 'Um realm seu' },
		authentik: { name: 'Authentik', desc: 'Uma aplicação sua' },
		github: { name: 'GitHub', desc: 'Por organização do GitHub' },
		oidc: { name: 'Outro (OIDC)', desc: 'Qualquer provedor com OpenID Connect' }
	},
	before: {
		title: 'Antes: registre o lumi no provedor',
		microsoft: [
			'No centro de administração do Microsoft Entra, abra os registros de aplicativo e crie um registro novo, só para contas deste diretório (um único locatário).',
			'Na visão geral do registro, copie o ID do diretório (locatário) e o ID do aplicativo (cliente).',
			'Em certificados e segredos, crie um segredo do cliente e copie o Valor, não o ID do segredo. Ele aparece uma vez só e tem validade: anote a data de renovação.'
		],
		google: [
			'No Google Cloud, crie credenciais OAuth do tipo aplicativo da Web, num projeto do seu Workspace.',
			'Copie o ID do cliente e o segredo do cliente.'
		],
		keycloak: [
			'No realm certo, crie um cliente OpenID Connect com autenticação do cliente ligada (cliente confidencial) e o fluxo padrão habilitado.',
			'Copie o ID do cliente e, nas credenciais dele, o segredo.'
		],
		authentik: [
			'Crie um provedor OAuth2/OpenID do tipo confidencial e uma aplicação que use esse provedor.',
			'Copie o ID do cliente, o segredo e o emissor (issuer) que o Authentik mostra no provedor.'
		],
		github: [
			'Nas configurações de desenvolvedor da organização (ou da sua conta), crie um OAuth App.',
			'O GitHub já pede um endereço de retorno: ponha o endereço do seu lumi por enquanto e troque no passo seguinte.',
			'Copie o Client ID e gere um segredo do cliente.'
		],
		oidc: [
			'Registre o lumi como cliente OpenID Connect confidencial, com o fluxo de código de autorização.',
			'Copie o ID do cliente, o segredo e o emissor (issuer).'
		]
	},
	form: {
		name: 'Nome no botão',
		nameHint: 'Na tela de entrada: "Entrar com {name}".',
		clientId: 'ID do cliente',
		clientIdMicrosoft: 'ID do aplicativo (cliente)',
		secret: 'Segredo do cliente',
		secretNewHint: 'Vai direto para o servidor, que guarda cifrado. Nunca mais aparece aqui.',
		secretMicrosoftHint: 'Cole o Valor do segredo, não o ID do segredo. Vai direto para o servidor, que guarda cifrado e nunca mais mostra.',
		secretSaved: 'Há um segredo salvo.',
		secretChange: 'Trocar segredo',
		secretKeep: 'Manter o salvo',
		secretChangeHint: 'Entra no lugar do salvo assim que você salvar. Nunca mais aparece aqui.',
		secretMissingHint: 'Nenhum segredo salvo. Sem ele o login falha.',
		tenant: 'ID do diretório (locatário)',
		tenantHint: 'Só contas deste diretório entram, e isso inclui os convidados que ele recebeu de fora. A restrição é o diretório, não o domínio do e-mail: a Microsoft não marca e-mails como verificados.',
		hostedDomain: 'Domínio do Workspace',
		hostedDomainHint: 'Por exemplo, exemplo.com. Só contas deste domínio entram. Em branco, qualquer conta Google já ligada entra.',
		issuer: 'Emissor (issuer)',
		issuerHints: {
			keycloak: 'O endereço do realm: https://sso.exemplo.com/realms/nome-do-realm',
			authentik: 'O endereço da aplicação, com a barra no fim: https://sso.exemplo.com/application/o/lumi/',
			oidc: 'Exatamente como o provedor anuncia, com https:// e com a barra final se houver.'
		},
		discovery: 'Endereço de descoberta',
		discoveryHint: 'Opcional. Só quando o documento openid-configuration não fica logo abaixo do emissor.',
		domains: 'Domínios de e-mail',
		domainsHint: 'Separe por vírgula. Com a criação de conta marcada, só entra quem tem e-mail destes domínios, verificado pelo provedor.',
		publicMail: {
			one: '{list} é um e-mail público: qualquer pessoa abre uma conta lá, então este domínio não restringe ninguém.',
			other: '{list} são e-mails públicos: qualquer pessoa abre uma conta lá, então estes domínios não restringem ninguém.'
		},
		hidden: 'Este formulário não tem campo para estas restrições. Elas continuam salvas e podem barrar quem deveria entrar:',
		restrictions: {
			allowed_tenants: 'Diretórios da Microsoft',
			hosted_domain: 'Domínio do Google Workspace',
			allowed_orgs: 'Organizações do GitHub'
		},
		dropHidden: 'Tirar estas restrições ao salvar',
		orgs: 'Organizações do GitHub',
		orgsHint: 'Separe por vírgula. Só membros ativos entram. A organização pode precisar aprovar o OAuth App.',
		jit: 'Criar conta no primeiro login',
		jitHint: 'Desligado, só entra quem já tem conta no lumi ligada a este provedor.',
		role: 'Papel na organização',
		roles: { member: 'Membro', guest: 'Convidado' },
		roleHint: 'Convidados só veem o que recebem.',
		advanced: 'Avançado',
		slug: 'Identificador',
		slugHint: 'Letras minúsculas, números e hífen. Aparece na auditoria.',
		scopes: 'Escopos extras',
		scopesHint: 'Separe por espaço. openid, email e profile vão sempre.',
		groupsClaim: 'Claim de grupos',
		groupsClaimHint: 'Onde o provedor manda os grupos da pessoa. Padrão: groups.',
		usernameClaim: 'Claim do nome de usuário',
		usernameClaimHint: 'De onde sai o nome da conta criada no primeiro login. Padrão: preferred_username.',
		emailLinking: 'Oferecer ligação por e-mail',
		emailLinkingHint: 'Quem chega com o e-mail verificado de uma conta existente pode ligar as duas, confirmando com a senha do lumi. Exige domínios de e-mail.',
		linkDomainsHint: 'Para a ligação por e-mail. Com a criação de conta marcada, também limitam quem entra.',
		linkDomainsMicrosoft: 'Para a ligação por e-mail. Na Microsoft só funciona se o aplicativo enviar a claim xms_edov; sem ela, preencher aqui com a criação de conta marcada barra a entrada de todos.',
		trustMfa: 'Confiar no segundo fator do provedor',
		trustMfaHint: 'Quem já passou por um segundo fator lá não digita o do lumi.',
		adminLogin: 'Permitir para entrar neste painel',
		adminLoginHint: 'Ainda sem efeito: hoje o painel só aceita usuário e senha.',
		save: 'Salvar',
		saveNew: 'Salvar e continuar',
		title: 'Configuração',
		unrestricted: 'Este provedor cria conta para qualquer pessoa que ele aceite (jit_unrestricted). Isso foi ligado pela API e continua assim ao salvar aqui.'
	},
	savedMsg: 'Provedor {name} salvo.',
	setup: {
		title: 'Ligar os dois lados',
		titleOn: 'Conexão',
		callback: 'Endereço de retorno',
		callbackCopied: 'Endereço de retorno copiado.',
		where: {
			microsoft: 'No registro do aplicativo, em autenticação, adicione uma plataforma do tipo Web e cole o endereço como URI de redirecionamento.',
			google: 'Nas credenciais OAuth, cole em URIs de redirecionamento autorizados.',
			keycloak: 'No cliente, cole em Valid redirect URIs.',
			authentik: 'No provedor OAuth2/OpenID, cole nos endereços de redirecionamento, em modo exato.',
			github: 'No OAuth App, cole em Authorization callback URL, no lugar do endereço provisório.',
			oidc: 'No registro do cliente, cole como endereço de redirecionamento permitido, sem mudar nada.'
		},
		test: 'Testar conexão',
		testing: 'Testando…',
		testHint: 'Confere se o servidor alcança o provedor. Não prova o ID nem o segredo do cliente: só o primeiro login prova.',
		testOk: 'O servidor alcança o provedor.',
		testBad: 'O teste encontrou um problema.',
		noTest: 'Este servidor não tem o teste de conexão.',
		checks: {
			discovery: 'Endereço do provedor',
			issuer: 'Emissor confere',
			jwks: 'Chaves de assinatura',
			unknown: 'Verificação {id}'
		},
		pass: 'certo',
		fail: 'falhou',
		skipped: 'não verificado',
		codes: {
			unreachable: 'O provedor não respondeu, ou só redirecionou para outro endereço, o que o lumi não segue. Confira o endereço, o certificado e se o servidor tem saída para ele.',
			address_blocked: 'O endereço aponta para uma rede bloqueada. Para um provedor na rede interna, quem opera o servidor libera a faixa em LUMI_SSO_ALLOWED_CIDRS.',
			issuer_mismatch: 'O provedor anuncia outro emissor. Copie o dele exatamente, com a barra final se houver.',
			invalid_document: 'O endereço respondeu algo que não é a configuração de um provedor OIDC.',
			no_keys: 'O provedor não publicou chaves de assinatura que o lumi aceite.',
			unknown: 'Não passou.'
		},
		enableHint: 'Colou o endereço lá? Então ligue.',
		nobody: 'Do jeito que está, só entra quem já ligou a própria conta a este provedor. Para receber pessoas novas, marque "Criar conta no primeiro login".',
		unreadable: 'O segredo salvo não abre com a chave atual do servidor (LUMI_SECRET_KEY). Recoloque a chave antiga ou digite o segredo de novo abaixo.'
	},
	mapping: {
		title: 'Grupos do provedor',
		subtitle: 'A cada login, quem está no grupo de lá entra no grupo do lumi como membro, e sai quando sai de lá.',
		empty: 'Nenhum grupo ligado.',
		noGroups: 'A organização ainda não tem grupos.',
		newGroup: 'Criar um grupo',
		cols: { value: 'No provedor', claim: 'Claim', group: 'Grupo do lumi', actions: 'Ações' },
		value: 'Grupo no provedor',
		group: 'Grupo do lumi',
		pick: 'Escolha um grupo',
		gone: 'grupo apagado',
		add: 'Ligar grupo',
		remove: 'Tirar',
		removeTitle: 'Tirar o grupo {value}?',
		removeBody: 'Quem só está em {group} por causa deste grupo do provedor sai dele, e perde o acesso que vinha daí.',
		addedMsg: 'Grupo ligado.',
		removedMsg: 'Grupo desligado.',
		hints: {
			microsoft: 'O ID do objeto do grupo, que aparece na visão geral do grupo no Microsoft Entra; não o nome. O aplicativo precisa enviar a claim de grupos (configuração de token do registro). Quem está em muitos grupos exige também a permissão de aplicativo GroupMember.Read.All, com consentimento do administrador.',
			google: 'O login do Google não envia grupos: um mapeamento aqui não tem efeito.',
			keycloak: 'O valor exato da claim, com maiúsculas. Com o caminho completo ligado no Keycloak, começa com barra: /eng/backend.',
			authentik: 'O nome exato do grupo no Authentik, com maiúsculas.',
			github: 'No formato organizacao/equipe, com o identificador da equipe. Só funciona com uma organização do GitHub preenchida acima.',
			oidc: 'O valor exato da claim de grupos, com maiúsculas.'
		}
	},
	errors: {
		secret_key_missing: 'O servidor não tem chave para cifrar segredos. Quem opera o servidor define LUMI_SECRET_KEY (32 bytes em base64: openssl rand -base64 32), reinicia e você tenta de novo.',
		slug_taken: 'Já existe um provedor com esse identificador. Escolha outro em Avançado.',
		jit_needs_restriction: 'Criar conta no primeiro login pede um limite: preencha o diretório, o domínio ou a organização de quem pode entrar.',
		tenant_not_allowed: 'Use o emissor de um único diretório da Microsoft; vários diretórios não são oferecidos aqui.',
		last_provider: 'É o único provedor ligado e a entrada por senha está fechada: ninguém mais entraria. Abra a entrada por senha em Políticas ou ligue outro provedor antes.',
		mapping_exists: 'Esse grupo do provedor já está ligado a esse grupo do lumi.',
		not_supported: 'Este servidor não aceita esse tipo de provedor.',
		invalid: 'O servidor recusou um dos campos. Confira os valores.',
		conflict: 'O servidor recusou a mudança porque o provedor mudou. Recarregue e tente de novo.'
	},
	fields: {
		name: 'Dê um nome de até 120 caracteres.',
		client_id: 'Cole o ID do cliente.',
		client_secret: 'Cole o segredo do cliente (até 4096 caracteres).',
		tenant: 'O ID do diretório tem a forma 00000000-0000-0000-0000-000000000000. Copie da visão geral do registro.',
		tenant_personal: 'Este é o diretório das contas pessoais da Microsoft: qualquer pessoa entraria. Use o ID do diretório da sua organização.',
		issuer_personal: 'Este emissor é o das contas pessoais da Microsoft: qualquer pessoa entraria. Use o do diretório da sua organização.',
		hosted_domain: 'Domínio inválido: use algo como exemplo.com.',
		issuer: 'O emissor precisa ser um endereço https:// sem ? nem #.',
		discovery_url: 'O endereço de descoberta precisa começar com https://.',
		domains: 'Domínio de e-mail inválido: use algo como exemplo.com, separado por vírgula.',
		link_domains: 'A ligação por e-mail precisa de ao menos um domínio de e-mail.',
		orgs: 'Organização do GitHub inválida: use o nome do endereço, separado por vírgula.',
		slug: 'Identificador inválido: comece com letra ou número; use a-z, 0-9 e hífen (até 63).',
		scopes: 'No máximo 13 escopos extras, sem caracteres especiais.',
		groups_claim: 'Nome de claim inválido.',
		username_claim: 'Nome de claim inválido.',
		value: 'Diga o grupo do provedor (até 512 caracteres).',
		group: 'Escolha um grupo do lumi.'
	}
};
