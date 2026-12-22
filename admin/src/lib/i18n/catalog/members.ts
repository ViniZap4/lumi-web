// pt-BR source catalog: people and roles in books (SPEC-ADMIN §2.11).

export const messages = {
	title: 'Quem tem acesso',
	matrix: 'Ver na matriz de acesso',
	who: 'Quem',
	role: 'Papel',
	kind: 'Tipo',
	actions: 'Ações',
	book: 'Livro',
	empty: 'Ninguém alcança este livro',
	giveAccess: 'Dar acesso',
	changeRole: 'Mudar papel',
	give: 'Dar papel',
	remove: 'Remover',
	what: {
		since: 'desde {date}',
		group: {
			one: '{n} pessoa',
			other: '{n} pessoas'
		},
		groupOnly: 'grupo',
		direct: 'só diretos',
		subgroups: 'e subgrupos',
		noGuests: 'menos convidados'
	},
	everyone: 'Toda a organização',
	indirect: {
		one: '{n} pessoa chega só por grupo ou organização',
		other: '{n} pessoas chegam só por grupo ou organização'
	},
	levels: {
		admin: 'Administra',
		edit: 'Edita',
		comment: 'Comenta',
		read: 'Lê',
		none: 'Sem acesso'
	},
	byOrg: 'pela organização',
	both: '{a} e {b}',
	more: '{a} e mais {n}',
	/** What holds a reach back, in a word or two. */
	limits: { archived: 'arquivado', read_only_book: 'só leitura', mirror: 'espelho', agent: 'agente' },
	by: 'por {via}',
	directly: 'direto',
	inherited: 'herdado de {name}',
	ceilings: 'limitado: {list}',
	seeAll: 'Ver todos na matriz',
	pills: {
		owner: 'dono',
		you: 'você',
		soleAdmin: 'única pessoa Admin',
		disabled: 'conta desativada'
	},
	notes: {
		token: 'Você entrou com um token: ele só mostra. Para mudar pessoas, entre com usuário e senha.',
		personal: 'Livro pessoal: só o dono entra, e o painel não muda isso.',
		mirror: 'Espelho de outro servidor: as pessoas mudam só no servidor de origem.',
		federated: 'Livro seguido de outro servidor: quem decide as pessoas é o servidor de origem.',
		archived: 'Livro arquivado: dá para tirar pessoas, não adicionar nem mudar papéis.',
		self: 'Esta é a sua conta: outra pessoa administradora muda o seu papel. Você ainda pode sair de um livro.',
		disabled: 'Conta desativada: dá para tirar ou reduzir o acesso, não dar mais.',
		standardGrants: 'Grupos só entram em livros de grupo ou da organização.',
		unavailable: 'Não deu para ler as concessões agora.',
		reachUnknown: 'Não deu para ler quem chega por grupos agora.'
	},
	picker: {
		person: 'Pessoa',
		personHint: 'Busque por nome ou nome de usuário.',
		book: 'Livro',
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
		loading: 'Lendo os papéis do livro…',
		failed: 'Não deu para ler os papéis deste livro. Feche e tente de novo.',
		current: 'atual',
		custom: 'personalizado',
		sensitive: 'gerencia o livro',
		sensitiveHint: 'Este papel gerencia pessoas, papéis ou o próprio livro.',
		narrower: 'A conta está desativada: só aparecem papéis que reduzem o acesso.'
	},
	dialog: {
		access: 'Dar acesso a {book}',
		subject: 'Para quem',
		person: 'Uma pessoa',
		addBook: 'Dar a {name} acesso a um livro',
		give: 'Dar um papel a {name} em {book}',
		change: 'Mudar o papel de {name} em {book}',
		addConfirm: 'Dar acesso',
		giveConfirm: 'Dar papel',
		changeConfirm: 'Mudar papel',
		effect: {
			when: 'Vale em até 5 s.',
			told: 'A pessoa e os admins do livro são avisados.',
			password: 'Dar mais acesso pede sua senha.'
		},
		groupEffect: {
			when: 'Vale em até 5 s para todos que o grupo ou a organização alcança.',
			self: 'Se alcançar você, os admins do livro são avisados.',
			password: 'Papéis que gerenciam o livro pedem sua senha.'
		}
	},
	removal: {
		title: 'Remover {name} de {book}?',
		selfTitle: 'Sair de {book}?',
		loses: 'Perde o acesso a este livro em até 5 s.',
		notes: 'As notas que escreveu ficam no livro.',
		stays: 'Continua com acesso a este livro por {via}.',
		staysHow: 'Para tirar tudo, mude também o grupo ou a concessão da organização.',
		unknown: 'O papel direto sai em até 5 s.',
		unknownHow: 'Se um grupo ou a organização também der acesso, a pessoa continua entrando.',
		done: '{name} saiu de {book}.',
		doneStays: '{name} não tem mais papel direto em {book}, mas continua com acesso por {via}.'
	},
	saved: '{name} agora tem o papel {role}. Vale em até 5 s.',
	invalid: 'Escolha a pessoa, o livro e o papel.',
	refusals: {
		book_kind: 'Livro pessoal não recebe outras pessoas.',
		federated: 'Quem decide as pessoas deste livro é o servidor de origem.',
		gone: 'Não encontrado: a pessoa ou o livro não existe mais, ou a pessoa já tinha saído. Recarregue a página.',
		unsupported: 'Este servidor ainda não permite mudar pessoas de um livro pelo painel.'
	},
	person: {
		title: 'Livros que alcança',
		searchLabel: 'Filtrar livros desta pessoa',
		searchPlaceholder: 'Filtrar por nome ou identificador',
		emptyTitle: 'Não alcança nenhum livro',
		emptyDesc: 'Nenhum papel direto, grupo ou concessão da organização.',
		emptySearchTitle: 'Nenhum livro com esse filtro',
		clear: 'Limpar filtro',
		error: 'Não deu para ler os livros desta pessoa agora.',
		direct: 'Papel direto',
		via: 'Também por',
		pager: 'Páginas de livros desta pessoa'
	},
	org: 'toda a organização'
};
