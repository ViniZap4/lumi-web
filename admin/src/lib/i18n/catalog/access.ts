// pt-BR source catalog: access (SPEC-ENTERPRISE §6.6, §15.3).

export const messages = {
	title: 'Acesso',
	eyebrow: 'Organização',
	subtitle: 'Quem alcança cada cofre, com que nível e por quê: a cadeia de motivos (direto, grupo, organização) e os tetos que tiraram algo. Nunca conteúdo nem caminhos de notas.',
	noOrg: 'Sem organização, o acesso é só por participação direta: veja os membros em cada cofre.',
	note: 'Cofres pessoais aparecem só para o dono. Com muitas contas ou cofres, os seletores mostram os primeiros 200; abra a matriz a partir da página da conta ou do cofre.',
	pick: {
		user: 'Por pessoa',
		group: 'Por grupo',
		vault: 'Por cofre',
		choose: 'Escolha…',
		show: 'Ver'
	},
	empty: {
		pickTitle: 'Escolha uma pessoa, um grupo ou um cofre',
		pickDesc: 'A matriz mostra uma fatia por vez: tudo o que uma pessoa alcança, tudo o que um grupo dá, ou quem alcança um cofre.',
		noneTitle: 'Nenhum acesso para {name}',
		noneDesc: 'Nenhuma participação, concessão ou regra dá acesso aqui.'
	},
	caption: 'Acesso de {name}: {n} linhas',
	count: { one: '{n} linha', other: '{n} linhas' },
	cols: {
		user: 'Pessoa',
		userId: 'Id da pessoa',
		vault: 'Cofre',
		vaultId: 'Id do cofre',
		level: 'Nível',
		via: 'Por quê',
		ceilings: 'Tetos'
	},
	levels: {
		admin: 'Admin',
		edit: 'Edita',
		comment: 'Comenta',
		read: 'Lê'
	},
	via: {
		owner: 'dono',
		direct: 'direto',
		group: 'grupo {slug}',
		groupOwner: 'dono do grupo {slug}',
		org: 'organização'
	},
	ceilings: {
		archived: 'arquivado',
		read_only_book: 'cofre somente leitura',
		mirror: 'espelho',
		agent: 'agente'
	},
	export: {
		button: 'Exportar CSV',
		needFilter: 'Escolha uma pessoa, um grupo ou um cofre antes de exportar.',
		filename: 'lumi-acesso'
	}
};
