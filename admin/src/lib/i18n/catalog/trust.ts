// pt-BR source catalog: trust (federation v2 trusted servers, SPEC-ENTERPRISE §14).

export const messages = {
	title: 'Servidores confiáveis',
	subtitle: 'Confiança da organização em outro servidor lumi: com ela, admins de livro criam e aceitam vínculos com esse servidor sem pedir ao operador. Cada vínculo continua limitado pelo próprio teto e pelo teto da confiança.',
	unavailableTitle: 'Este servidor ainda não tem confiança entre servidores',
	unavailableDesc: 'As rotas de federação v2 não responderam. Os vínculos por livro continuam na página Federações.',
	self: {
		title: 'Este servidor',
		hint: 'Leia esta impressão digital para o admin do outro servidor por um canal à parte (telefone, chamada, presencial). Ele faz o mesmo com a dele.',
		url: 'Endereço',
		fingerprint: 'Impressão digital'
	},
	add: 'Aprovar servidor',
	list: 'Aprovados',
	emptyTitle: 'Nenhum servidor confiável',
	emptyDesc: 'Sem confiança, cada vínculo com outro servidor passa pelo operador (LUMI_FEDERATION_OPERATORS).',
	cols: {
		server: 'Servidor',
		level: 'Nível',
		ceiling: 'Teto',
		subjects: 'Sujeitos',
		expires: 'Expira',
		links: 'Vínculos'
	},
	levels: {
		link: 'vínculos',
		link_groups: 'vínculos e grupos'
	},
	levelHints: {
		link: 'Admins de livro com vault.federate criam e aceitam vínculos com esse servidor.',
		link_groups: 'Também concessões e pastas para grupos desse servidor (grupo@servidor).'
	},
	states: {
		active: 'ativa',
		expired: 'expirada',
		revoked: 'revogada'
	},
	noCeiling: 'sem teto',
	allSubjects: 'todos',
	never: 'nunca',
	keyMismatch: { one: '{n} vínculo com outra chave: parado até fixar a chave de novo', other: '{n} vínculos com outra chave: parados até fixar a chave de novo' },
	linkCount: { one: '{n} vínculo', other: '{n} vínculos' },
	stopped: { one: '{n} vínculo parado', other: '{n} vínculos parados' },
	previousKey: 'Chave anterior, aceita até {when}',
	pending: {
		label: 'Chave nova NÃO VERIFICADA',
		body: 'Em {when} o servidor apresentou uma chave que a chave fixada não assinou. Pode ser uma troca legítima ou um ataque. Não fixe a partir daqui: peça ao admin do outro lado a chave e a impressão digital por um canal à parte e use “Fixar chave”.'
	},
	edit: 'Alterar',
	revoke: 'Revogar',
	repin: 'Fixar chave',
	form: {
		approveTitle: 'Aprovar um servidor',
		editTitle: 'Alterar a confiança em {host}',
		approve: 'Aprovar',
		save: 'Salvar',
		url: 'Endereço do servidor',
		urlHint: 'Como https://lumi.exemplo.org. O painel nunca contata esse endereço; o servidor do lumi busca a identidade dele.',
		fingerprint: 'Impressão digital que o admin do outro lado leu para você',
		fingerprintHint: '8 grupos de 4 caracteres (0-9, a-f). Digite o que ouviu; o servidor só aprova se conferir com a chave.',
		publicKey: 'Chave pública (opcional)',
		publicKeyHint: '64 caracteres hexadecimais. Vazio: o servidor pede a chave ao outro servidor e confere com a impressão digital digitada.',
		orgName: 'Nome da organização do outro lado (opcional)',
		level: 'Nível',
		ceiling: 'Teto de capacidades',
		ceilingNone: 'Sem teto (cada vínculo usa só o próprio teto)',
		ceilingSet: 'Limitar a estas capacidades',
		subjects: 'Sujeitos permitidos',
		subjectsHint: 'Um por linha: nome@{peer} ou group:nome@{peer}; * vale no nome. Vazio: todos.',
		expires: 'Expira em',
		expiresHint: 'Vazio: não expira. Ao expirar, os vínculos pausam (não são revogados) até renovar.',
		badUrl: 'Endereço inválido: use http(s)://servidor, sem usuário, consulta nem fragmento.',
		badFingerprint: 'A impressão digital tem 32 caracteres hexadecimais (8 grupos de 4).',
		badKey: 'A chave pública tem 64 caracteres hexadecimais.',
		badSubjects: 'Sujeito inválido: {entry}',
		tooManySubjects: 'No máximo 200 sujeitos.',
		badCeiling: 'Capacidade desconhecida no teto.',
		badLevel: 'Nível de confiança inválido.',
		badExpiry: 'Data de expiração inválida.',
		pastExpiry: 'A expiração precisa ser depois de hoje.',
		orgNameLong: 'O nome tem no máximo 200 caracteres.',
		nothing: 'Nada mudou.',
		approved: 'Servidor {host} aprovado.',
		updated: 'Confiança em {host} alterada.',
		gone: 'Essa confiança não existe mais. Recarregue a página.'
	},
	revokeDialog: {
		title: 'Revogar a confiança em {host}?',
		body: 'Todos os vínculos com esse servidor são cortados: o aviso assinado vai para os seguidores e as sessões abertas fecham em até 5 s. Para voltar, é preciso aprovar de novo.',
		typeLabel: 'Para confirmar, digite o endereço',
		typeError: 'O endereço digitado não confere.',
		message: 'Confiança em {host} revogada.'
	},
	repinDialog: {
		title: 'Fixar uma chave nova para {host}',
		body: 'Só depois de conferir por um canal à parte. Todos os vínculos com esse servidor passam para a chave nova, sem período de transição.',
		key: 'Chave pública nova (64 caracteres hexadecimais)',
		fingerprint: 'Impressão digital que o admin do outro lado leu para você',
		message: 'Chave de {host} fixada.'
	},
	health: {
		title: 'Saúde dos vínculos',
		hint: 'Contadores desde que o servidor iniciou. Recusas por causa: teto, pasta restrita, confiança.',
		empty: 'Nenhum vínculo ativo com servidores confiáveis.',
		unavailable: 'Este servidor não informa a saúde dos vínculos.',
		book: 'Livro',
		peer: 'Servidor',
		connection: 'Conexão',
		connected: 'conectado',
		offline: 'desconectado',
		frames: 'Quadros (entrada / saída)',
		last: 'Último quadro',
		denied: 'Recusados',
		none: 'nenhum',
		causes: {
			ceiling: 'teto',
			folder: 'pasta',
			trust: 'confiança'
		}
	}
};
