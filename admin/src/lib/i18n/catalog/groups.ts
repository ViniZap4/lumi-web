// pt-BR source catalog: groups (SPEC-ENTERPRISE §4, §15.3).

export const messages = {
	title: 'Grupos',
	pick: 'Escolha um grupo na lista.',
	subtitle: 'Grupos aninham até 5 níveis. Uma concessão a um grupo alcança os subgrupos, a não ser que diga "sem herança".',
	noOrg: {
		title: 'Grupos precisam de uma organização',
		desc: 'Crie a organização primeiro; sem ela o servidor não tem grupos.',
		link: 'Ir para Organização'
	},
	empty: {
		title: 'Nenhum grupo',
		desc: 'Crie o primeiro grupo para dar acesso a livros por equipe.'
	},
	cols: {
		group: 'Grupo',
		level: 'Nível',
		members: 'Membros'
	},
	roles: {
		owner: 'Dono',
		maintainer: 'Mantenedor',
		member: 'Membro'
	},
	create: {
		open: 'Novo grupo',
		title: 'Novo grupo',
		confirm: 'Criar grupo',
		name: 'Nome',
		nameError: 'Dê um nome de até 120 caracteres.',
		slug: 'Identificador',
		slugHint: 'Letras minúsculas, números e hífen. É o nome estável nos mapeamentos de SSO e na federação.',
		slugError: 'Identificador inválido: comece com letra ou número; use a-z, 0-9 e hífen (até 63).',
		parent: 'Dentro de',
		root: 'Nenhum (grupo raiz)',
		parentError: 'Grupo pai inválido.',
		description: 'Descrição',
		descError: 'A descrição tem no máximo 500 caracteres.',
		optional: '(opcional)',
		message: 'Grupo {name} criado.'
	},
	detail: {
		pageTitle: 'Grupo {name}',
		notFound: 'Grupo não encontrado.',
		level: 'nível {n} de 5',
		access: 'Acesso do grupo',
		edit: {
			open: 'Editar',
			title: 'Editar o grupo',
			confirm: 'Salvar',
			name: 'Nome',
			description: 'Descrição',
			nameError: 'Dê um nome de até 120 caracteres.',
			descError: 'A descrição tem no máximo 500 caracteres.',
			message: 'Grupo atualizado.'
		},
		move: {
			open: 'Mover',
			title: 'Mover {name}',
			confirm: 'Mover grupo',
			parent: 'Novo grupo pai',
			root: 'Nenhum (vira grupo raiz)',
			hint: 'Mover muda as concessões herdadas de todo o subgrupo. Só aparecem destinos que respeitam os 5 níveis. Pede sua senha.',
			invalid: 'Grupo pai inválido.',
			message: 'Grupo movido.'
		},
		remove: {
			open: 'Apagar',
			title: 'Apagar o grupo {name}?',
			confirm: 'Apagar grupo',
			body: 'Apaga as participações, as concessões do grupo e os mapeamentos de SSO. Recusado se o grupo tiver subgrupos ou for dono de livros. Pede sua senha.',
			typeError: 'O identificador digitado não confere.',
			message: 'Grupo {name} apagado.'
		},
		members: {
			title: 'Membros',
			add: 'Adicionar pessoa',
			empty: 'Ninguém neste grupo',
			emptyDesc: 'Adicione pessoas aqui ou mapeie um grupo do provedor de identidade.',
			user: 'Conta',
			role: 'Papel no grupo',
			source: 'Origem',
			added: 'Desde',
			actions: 'Ações',
			idp: 'pelo provedor de identidade',
			idpTitle: 'Gerido pelo provedor de identidade: o próximo login pode refazer esta participação.',
			manual: 'manual',
			changeRole: 'Papel',
			remove: 'Tirar'
		},
		member: {
			addTitle: 'Adicionar a {name}',
			add: 'Adicionar',
			roleTitle: 'Papel de {name} no grupo',
			save: 'Mudar papel',
			username: 'Nome de usuário',
			hint: 'Adicionar a si mesmo pede sua senha e avisa os donos do grupo e os admins dos livros que ele alcança.',
			idpHint: 'Esta participação vem do provedor de identidade: o próximo login pode refazê-la.',
			roleError: 'Papel inválido.',
			userError: 'Diga o nome de usuário.',
			unknownUser: 'Nenhuma conta chamada {name}.',
			message: '{name} agora é {role} do grupo.'
		},
		removeMember: {
			title: 'Tirar {name} do grupo?',
			confirm: 'Tirar do grupo',
			body: 'A pessoa perde na hora o acesso que vinha deste grupo e dos grupos acima dele; conexões abertas fecham em até 5 s.',
			invalid: 'Conta inválida.',
			message: '{name} saiu do grupo.'
		},
		books: {
			title: 'Livros que o grupo alcança',
			empty: 'Nenhum livro',
			emptyDesc: 'Nenhuma concessão a este grupo nem aos grupos acima dele.',
			unavailable: 'Não deu para ler o acesso do grupo agora.',
			people: { one: '{n} pessoa', other: '{n} pessoas' }
		},
		children: {
			title: 'Subgrupos',
			empty: 'Sem subgrupos',
			members: { one: '{n} membro', other: '{n} membros' }
		}
	}
};
