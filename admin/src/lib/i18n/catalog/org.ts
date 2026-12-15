// pt-BR source catalog: org (SPEC-ENTERPRISE §3, §15.3).

export const messages = {
	title: 'Organização',
	eyebrow: 'Organização',
	subtitle: 'Uma organização opcional por servidor: liga grupos, cofres de grupo e da organização e as políticas. Sem ela o servidor funciona como sempre.',
	tokenNotice: 'Você entrou com um token lpa_. Membros de grupos, concessões e entrar num cofre precisam de uma pessoa: entre com usuário e senha para fazer essas mudanças.',
	none: {
		title: 'Sem organização',
		desc: 'Criar a organização é a escolha que liga grupos, cofres de grupo e da organização. Todas as contas ativas viram membros.'
	},
	facts: {
		name: 'Nome',
		slug: 'Identificador',
		defaultRole: 'Papel de contas novas',
		retention: 'Retenção da auditoria',
		created: 'Criada em'
	},
	days: { one: '{n} dia', other: '{n} dias' },
	roles: {
		owner: 'Dono',
		admin: 'Admin',
		member: 'Membro',
		guest: 'Convidado'
	},
	members: {
		title: 'Membros',
		desc: 'Papel de cada conta na organização. Papéis da organização não são papéis de cofre.',
		search: 'Buscar por nome de usuário',
		empty: 'Nenhum membro encontrado',
		user: 'Conta',
		role: 'Papel na organização',
		actions: 'Ações',
		pager: 'Páginas de membros'
	},
	create: {
		open: 'Criar organização',
		title: 'Criar a organização',
		confirm: 'Criar',
		body: 'Todas as contas ativas viram membros; as listadas em Donos viram donos. Pede sua senha.',
		name: 'Nome',
		nameError: 'Dê um nome de até 120 caracteres.',
		slug: 'Identificador',
		slugHint: 'Letras minúsculas, números e hífen; não muda depois.',
		slugError: 'Identificador inválido: comece com letra ou número; use a-z, 0-9 e hífen (até 63).',
		owners: 'Donos',
		ownersHint: 'Nomes de usuário separados por vírgula. Pelo menos um.',
		ownersError: 'Diga pelo menos um dono.',
		defaultRole: 'Papel de contas novas',
		roleError: 'Papel inválido.',
		retention: 'Retenção da auditoria (dias)',
		retentionHint: 'De {min} a {max} dias. Nunca muda sem você pedir.',
		retentionError: 'A retenção vai de 30 a 3650 dias.',
		message: 'Organização {name} criada.'
	},
	edit: {
		open: 'Editar',
		title: 'Editar a organização',
		confirm: 'Salvar',
		nameError: 'Dê um nome de até 120 caracteres.',
		roleError: 'Papel inválido.',
		message: 'Organização atualizada.'
	},
	remove: {
		open: 'Apagar organização',
		title: 'Apagar a organização {name}?',
		confirm: 'Apagar organização',
		body: 'Só é possível sem grupos, sem cofres de grupo ou da organização e sem concessões à organização. O servidor volta a funcionar sem organização. Pede sua senha.',
		typeError: 'O identificador digitado não confere.',
		gone: 'A organização já não existe.',
		message: 'Organização apagada.'
	},
	role: {
		open: 'Mudar papel',
		title: 'Papel de {name} na organização',
		confirm: 'Mudar papel',
		hint: 'Mudar donos e admins pede sua senha. O último dono não pode ser rebaixado.',
		invalid: 'Conta ou papel inválido.',
		message: '{name} agora é {role}.'
	}
};
