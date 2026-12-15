// pt-BR source catalog: errors.

export const messages = {
	unexpected: 'O painel teve um erro inesperado.',
	unauthorized: 'O token deixou de valer (expirou ou foi revogado).',
	notFound: 'Não encontrado: talvez já tenha sido apagado.',
	refused: 'O servidor recusou os dados.',
	refusedWith: 'O servidor recusou os dados: {detail}',
	conflict: 'A ação conflita com o estado atual do servidor.',
	conflictWith: 'Conflito: {detail}',
	soleAdminVaults: 'Este usuário é dono de cofres. Confirme que os cofres também serão apagados.',
	tooLarge: 'Os dados enviados são grandes demais.',
	rateLimitedIn: 'Muitas tentativas. Tente de novo em {s} s.',
	rateLimited: 'Muitas tentativas. Aguarde um pouco.',
	lockedLater: 'Conta bloqueada — tente de novo mais tarde.',
	lockedIn: 'Conta bloqueada — tente de novo em {min} min',
	server: 'O servidor do lumi teve um erro interno. Veja os logs (component=admin).',
	offline: 'A API de administração não respondeu. O servidor está no ar e com LUMI_ADMIN_ADDR ligado?',
	invalidResponse: 'A API de administração respondeu num formato inesperado (versões diferentes?).',
	unexpectedStatus: 'A API de administração respondeu com um status inesperado ({status}).',
	stepUp: 'Esta ação pede que você confirme com sua senha.',
	stepUpFailed: 'Não foi possível confirmar: senha incorreta ou confirmação indisponível neste servidor.',
	stepUpNeedsCode: 'Digite também o código do seu segundo fator (app autenticador ou código de recuperação).',
	stepUpBadCode: 'Código do segundo fator incorreto.',
	stepUpUnavailable: 'Este servidor ainda não oferece a confirmação por senha.',
	sessionRequired: 'Esta ação precisa de uma pessoa: entre no painel com usuário e senha (sessão), não com um token lpa_.',
	forbidden: 'O servidor recusou a ação para esta conta.',
	readOnlyBook: 'Este cofre está somente leitura.',
	orgRequired: 'Este servidor ainda não tem organização: crie uma em Organização.',
	codes: {
		org_exists: 'Já existe uma organização neste servidor.',
		org_in_use: 'A organização ainda tem grupos, cofres de grupo ou da organização, ou concessões: remova-os antes.',
		last_org_owner: 'É o último dono da organização: promova outra pessoa antes.',
		last_group_owner: 'É o último dono de um grupo que tem cofres: promova outra pessoa antes.',
		group_exists: 'Já existe um grupo com esse identificador.',
		group_depth: 'Os grupos aninham no máximo 5 níveis.',
		group_cycle: 'Um grupo não pode ficar dentro de si mesmo ou de um subgrupo seu.',
		group_has_children: 'O grupo tem subgrupos: mova ou apague os subgrupos antes.',
		group_owns_books: 'O grupo é dono de cofres: transfira os cofres antes.',
		book_kind: 'O tipo deste cofre não permite essa ação (cofres pessoais nunca recebem concessões).',
		federated: 'Cofres federados não mudam de tipo nem recebem essa ação.',
		federated_book: 'Cofres federados não mudam de tipo nem recebem essa ação.',
		unknown_group: 'Grupo desconhecido.',
		unknown_role: 'Papel desconhecido neste cofre.'
	},
	field: {
		username: 'Nome de usuário inválido: de 3 a 32 caracteres entre a-z, 0-9, _ e -, em minúsculas, sem separador nas pontas.',
		password: 'Senha inválida: de 8 a 72 bytes, não só dígitos; só com letras, pelo menos 10 caracteres.',
		display_name: 'Nome de exibição com no máximo 80 caracteres.'
	},
	conflicts: {
		lastAdmin: 'É o último administrador do servidor ativo: marque outra conta antes de tirar esta.',
		notSession: 'Este acesso é por token: revogue o token na página Tokens.',
		username: 'Esse nome de usuário já está em uso.',
		inactiveLink: 'Esse vínculo de federação já não estava ativo.'
	},
	rules: {
		usernameLength: 'O nome de usuário precisa ter de 3 a 32 caracteres.',
		usernameChars: 'Use só letras minúsculas, números, _ e -.',
		usernameEdges: 'O nome não pode começar nem terminar com _ ou -.',
		passwordBytes: 'A senha passa de 72 bytes.',
		passwordShort: 'A senha precisa ter pelo menos 8 caracteres.',
		passwordDigits: 'A senha não pode ter só dígitos.',
		passwordLetters: 'Uma senha só com letras precisa de pelo menos 10 caracteres.',
		displayName: 'O nome de exibição tem no máximo 80 caracteres.',
		mismatch: 'As senhas não conferem.'
	}
};
