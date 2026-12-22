// pt-BR source catalog: login.

export const messages = {
	title: 'Entrar',
	where: 'Administração de {host}. Só contas que administram o servidor entram aqui.',
	method: 'Forma de entrar',
	tabUser: 'Usuário',
	tabToken: 'Token',
	user: 'Usuário',
	password: 'Senha',
	passwordHint: 'Sua conta do lumi, se ela for administradora do servidor. A sessão dura até 12 horas e “Sair” a encerra no servidor.',
	submit: 'Entrar',
	checking: 'Conferindo…',
	noEntry: 'Minha conta não entra',
	noEntryBody: 'Só contas marcadas como administradoras do servidor entram aqui. No servidor (ZimaOS), na pasta do deploy:',
	grantCmd: 'docker compose -p lumi-prod exec server /lumi-server admin grant <usuário>',
	noEntryHint: 'O admin criado no primeiro boot ({env}) já é administrador. Depois de 10 senhas erradas a conta fica bloqueada por um tempo; {cmd} libera.',
	unlockCmd: 'user unlock <usuário>',
	tokenLabel: 'Token de administração',
	tokenHint: 'Criado só no terminal do servidor. O painel guarda o token na memória do servidor dele, nunca no navegador; a sessão dura até 12 horas.',
	howToken: 'Como conseguir um token',
	howTokenBody: 'No servidor (ZimaOS), na pasta do deploy:',
	createCmd: 'docker compose -p lumi-prod exec server /lumi-server token create painel',
	howTokenHint: 'O token aparece uma única vez. Padrão de 30 dias ({ttl} para menos). Liste e revogue com {list} e {revoke}.',
	listCmd: 'token list',
	revokeCmd: 'token revoke <id>',
	reasons: {
		sessao: 'Sua sessão no painel terminou. Entre de novo.',
		token: 'O acesso deixou de valer (expirou, foi revogado ou a conta perdeu a permissão). Entre de novo.',
		saiu: 'Você saiu do painel.'
	},
	tooMany: 'Muitas tentativas. Tente de novo em {s} s.',
	mfa: {
		prompt: 'Senha certa. Agora o código do seu segundo fator.',
		code: 'Código',
		hint: 'Os 6 dígitos do app autenticador, ou um código de recuperação.',
		submit: 'Confirmar',
		restart: 'Começar de novo',
		badCode: 'Código incorreto.',
		expired: 'A verificação expirou. Entre de novo com usuário e senha.'
	},
	badLogin: 'Usuário ou senha inválidos, ou a conta não é administradora do servidor.',
	notAToken: 'Isso não parece um token de administração do lumi (lpa_…, 47 caracteres).',
	badToken: 'Token inválido, expirado ou revogado.'
};
