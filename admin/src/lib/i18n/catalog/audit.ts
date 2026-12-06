// pt-BR source catalog: audit.

export const messages = {
	title: 'Auditoria',
	eyebrow: 'Servidor',
	subtitle: 'O audit_log inteiro, mais novo primeiro: ações das pessoas e do admin. Ações do terminal aparecem com o token “cli”.',
	exportCsv: 'Exportar CSV',
	filtersLabel: 'Filtros da auditoria',
	action: 'Ação',
	user: 'Usuário',
	userPlaceholder: 'nome ou id',
	vault: 'Cofre',
	vaultPlaceholder: 'identificador ou id',
	from: 'De',
	to: 'Até',
	origin: 'Origem',
	originAll: 'Tudo',
	originAdmin: 'Só ações de admin',
	filter: 'Filtrar',
	clear: 'Limpar',
	tz: 'Datas no horário de Brasília. Usuário e cofre aceitam o nome exato ou o id.',
	ignored: 'Filtro ignorado: {fields} inválido(s).',
	noMatch: 'Nenhum {fields} com esse nome.',
	or: ' ou ',
	filtering: {
		user: 'Filtrando a conta {user}.',
		vault: 'Filtrando o cofre {vault}.',
		both: 'Filtrando a conta {user} e o cofre {vault}.'
	},
	emptyFilteredTitle: 'Nada com esses filtros',
	emptyTitle: 'Nenhuma entrada',
	emptyFilteredDesc: 'Amplie as datas ou tire um filtro.',
	emptyDesc: 'As ações aparecem aqui assim que alguém usar o servidor.',
	cols: {
		when: 'Quando',
		action: 'Ação',
		who: 'Quem / alvo',
		ip: 'IP',
		details: 'Detalhes'
	},
	filterBy: 'Filtrar por {action}',
	pagerLabel: 'Páginas da auditoria',
	csvNote: 'O CSV leva até 10 000 linhas com os filtros atuais, a partir da mais nova.',
	export: {
		sessionEnded: 'Sessão encerrada.',
		invalidFilter: 'Filtro inválido.',
		unknownFilter: 'Usuário ou cofre do filtro não encontrado.',
		interrupted: '# exportação interrompida: a API parou de responder',
		filename: 'lumi-auditoria'
	}
};
