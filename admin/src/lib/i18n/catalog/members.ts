// pt-BR source catalog: people and roles in books (SPEC-ADMIN §2.11).

export const messages = {
	title: 'Pessoas e grupos',
	matrix: 'Ver na matriz de acesso',
	who: 'Quem',
	role: 'Papel',
	reach: 'Alcance',
	joined: 'Entrou',
	actions: 'Ações',
	book: 'Cofre',
	empty: 'Ninguém alcança este cofre',
	addPerson: 'Adicionar pessoa',
	addGroup: 'Adicionar grupo',
	addBook: 'Adicionar a um cofre',
	change: 'Mudar',
	give: 'Dar papel',
	remove: 'Remover',
	noDirect: 'sem papel direto',
	levels: {
		admin: 'Administra',
		edit: 'Edita',
		comment: 'Comenta',
		read: 'Lê',
		none: 'Sem acesso'
	},
	inherits: 'Subgrupos herdam',
	noInherits: 'Só membros diretos do grupo',
	also: 'também por {via}',
	by: 'por {via}',
	roleVia: '{via} ({role})',
	inherited: 'herdado de {name}',
	ceilings: 'limitado: {list}',
	moreReach: 'Mais {n} alcançam este cofre por grupos ou pela organização.',
	seeAll: 'Ver todos na matriz',
	pills: {
		owner: 'dono',
		you: 'você',
		soleAdmin: 'única pessoa Admin',
		disabled: 'conta desativada'
	},
	notes: {
		token: 'Você entrou com um token: ele só mostra. Para mudar pessoas, entre com usuário e senha.',
		personal: 'Cofre pessoal: só o dono entra, e o painel não muda isso.',
		mirror: 'Espelho de outro servidor: as pessoas mudam só no servidor de origem.',
		federated: 'Cofre seguido de outro servidor: quem decide as pessoas é o servidor de origem.',
		archived: 'Cofre arquivado: dá para tirar pessoas, não adicionar nem mudar papéis.',
		self: 'Esta é a sua conta: outra pessoa administradora muda o seu papel. Você ainda pode sair de um cofre.',
		disabled: 'Conta desativada: dá para tirar ou reduzir o acesso, não dar mais.',
		standardGrants: 'Grupos só entram em cofres de grupo ou da organização.',
		unavailable: 'Não deu para ler as concessões agora.',
		reachUnknown: 'Não deu para ler quem chega por grupos agora.'
	},
	picker: {
		person: 'Pessoa',
		personHint: 'Busque por nome ou nome de usuário.',
		book: 'Cofre',
		bookHint: 'Busque por nome ou identificador.',
		searching: 'Buscando…',
		none: 'Nada encontrado.',
		failed: 'Não deu para buscar agora. Tente de novo.',
		results: { one: '{n} resultado', other: '{n} resultados' },
		block: {
			disabled: 'conta desativada',
			mirror: 'espelho: muda na origem',
			federated: 'seguido: muda na origem',
			self: 'é você',
			direct: 'já tem papel direto'
		}
	},
	roles: {
		legend: 'Papel',
		loading: 'Lendo os papéis do cofre…',
		failed: 'Não deu para ler os papéis deste cofre. Feche e tente de novo.',
		current: 'atual',
		custom: 'personalizado',
		sensitive: 'gerencia o cofre',
		sensitiveHint: 'Este papel gerencia pessoas, papéis ou o próprio cofre.',
		narrower: 'A conta está desativada: só aparecem papéis que reduzem o acesso.'
	},
	dialog: {
		addPerson: 'Adicionar uma pessoa a {book}',
		addBook: 'Adicionar {name} a um cofre',
		give: 'Dar um papel a {name} em {book}',
		change: 'Mudar o papel de {name} em {book}',
		grant: 'Dar acesso a um grupo em {book}',
		addConfirm: 'Adicionar',
		giveConfirm: 'Dar papel',
		changeConfirm: 'Mudar papel',
		effect: 'Vale em até 5 s. A pessoa e os admins do cofre são avisados. Dar mais acesso pede sua senha.',
		groupEffect: 'Vale em até 5 s para todos que o grupo ou a organização alcança.'
	},
	removal: {
		title: 'Remover {name} de {book}?',
		selfTitle: 'Sair de {book}?',
		loses: 'Perde o acesso a este cofre em até 5 s. As notas que escreveu ficam no cofre.',
		stays: 'Continua com acesso a este cofre por {via}. Para tirar tudo, mude também o grupo ou a concessão da organização.',
		unknown: 'O papel direto sai em até 5 s. Se um grupo ou a organização também der acesso, a pessoa continua entrando.',
		done: '{name} saiu de {book}.',
		doneStays: '{name} não tem mais papel direto em {book}, mas continua com acesso por {via}.'
	},
	saved: '{name} agora tem o papel {role}. Vale em até 5 s.',
	invalid: 'Escolha a pessoa, o cofre e o papel.',
	refusals: {
		book_kind: 'Cofre pessoal não recebe outras pessoas.',
		federated: 'Quem decide as pessoas deste cofre é o servidor de origem.',
		gone: 'Não encontrado: a pessoa ou o cofre não existe mais, ou a pessoa já tinha saído. Recarregue a página.',
		unsupported: 'Este servidor ainda não permite mudar pessoas de um cofre pelo painel.'
	},
	person: {
		title: 'Cofres que alcança',
		searchLabel: 'Filtrar cofres desta pessoa',
		searchPlaceholder: 'Filtrar por nome ou identificador',
		emptyTitle: 'Não alcança nenhum cofre',
		emptyDesc: 'Nenhum papel direto, grupo ou concessão da organização.',
		emptySearchTitle: 'Nenhum cofre com esse filtro',
		clear: 'Limpar filtro',
		error: 'Não deu para ler os cofres desta pessoa agora.',
		direct: 'Papel direto',
		via: 'Por grupos e organização',
		level: 'Resultado',
		pager: 'Páginas de cofres desta pessoa'
	},
	org: 'organização'
};
