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
