// pt-BR source catalog: invites.

export const messages = {
	title: 'Convites',
	subtitle: 'Links de entrada em livros, criados pelos admins de cada livro no app. Aqui dá para ver quem convidou, quantos usos sobram e revogar um link vazado. O link em si nunca aparece.',
	filterBy: 'Filtrar por estado',
	valid: 'Válidos',
	all: 'Todos',
	allVaults: 'Todos os livros',
	emptyActiveTitle: 'Nenhum convite válido',
	emptyTitle: 'Nenhum convite',
	emptyDesc: 'Quando um admin de livro criar um convite no app, ele aparece aqui.',
	cols: {
		vault: 'Livro',
		role: 'Papel',
		inviter: 'Convidou',
		state: 'Estado',
		uses: 'Usos',
		expires: 'Expira',
		created: 'Criado',
		actions: 'Ações'
	},
	hashTitle: 'Identificador (hash), não o link',
	usesOf: '{used} de {max}',
	revoke: 'Revogar',
	pagerLabel: 'Páginas de convites',
	dialog: {
		title: 'Revogar o convite de {slug}?',
		confirm: 'Revogar convite',
		body: 'O link (papel {role}, {left} sobrando) deixa de valer na hora. Quem já entrou por ele continua membro.',
		uses: {
			one: '{n} uso',
			other: '{n} usos'
		},
		invalid: 'Convite inválido.',
		message: 'Convite revogado: o link deixa de valer.'
	}
};
